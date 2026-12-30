import { parentPort, workerData } from "node:worker_threads";
import { createDebug } from "obug";
import { createBatchScheduler } from "./batch-scheduler";
import { LINT_BATCH_WINDOW_MS, PLUGIN_NAME } from "./constants";
import type { OverlayPayloadSink } from "./linter";
import { createLinter } from "./linter";
import { serializeError } from "./serialized-error";
import type { ResolvedOptions, WorkerRequest, WorkerResponse } from "./types";

const debug = createDebug(`${PLUGIN_NAME}:worker`);

const options = workerData.options as ResolvedOptions;
const { plugin } = options;
const overlayActive = Boolean(workerData.overlayActive);
const root = workerData.root as string | undefined;

// Errors reach the main thread, which owns the logger. A failed Stylelint start
// rejects every later lint with the same error object. Send that error one time.
let lastError: unknown;
const postError = (error: unknown) => {
  if (error === lastError) {
    return;
  }
  lastError = error;
  parentPort?.postMessage({
    type: "error",
    error: serializeError(error),
  } satisfies WorkerResponse);
};

// When the custom overlay is enabled, forward the structured payload to the
// main thread via parentPort; the main thread then pushes it over WebSocket to
// the browser. The terminal channel keeps using the legacy stdout path (no
// `emit` adapter → falls back to `log()`/`console.log`).
const onOverlayPayload: OverlayPayloadSink | undefined = overlayActive
  ? (payload) =>
      parentPort?.postMessage({
        type: "overlay-payload",
        payload,
      } satisfies WorkerResponse)
  : undefined;

// Worker emits to stdout only — no Vite PluginContext available here.
const linter = createLinter(
  options,
  { onOverlayPayload, onError: postError },
  root,
);

// Lint jobs run one at a time. The main thread sends a flush message in
// `buildEnd` and stops the worker only after the reply, so no result is lost.
let queue = Promise.resolve();
const enqueue = (task: () => void | Promise<void>) => {
  queue = queue.then(task).catch(postError);
};

const pendingLintIds = new Set<string>();
const lintBatchScheduler = createBatchScheduler(LINT_BATCH_WINDOW_MS, () => {
  if (pendingLintIds.size === 0) {
    return;
  }
  const ids = [...pendingLintIds];
  pendingLintIds.clear();
  debug(`lint ${ids.join(", ")}`);
  enqueue(() => linter.lintMany(ids));
});

debug("==== worker start ====");

parentPort?.on("message", (message: WorkerRequest) => {
  if (message.type === "lint") {
    for (const id of message.ids) {
      pendingLintIds.add(id);
    }
    lintBatchScheduler.schedule();
    return;
  }
  // Keep message order: finish the pending lint batch before invalidating,
  // resetting, flushing, or removing anything.
  lintBatchScheduler.flush();
  switch (message.type) {
    case "flush":
      queue.then(() =>
        parentPort?.postMessage({ type: "flushed" } satisfies WorkerResponse),
      );
      break;
    case "reset":
      enqueue(async () => {
        linter.reset();
        if (plugin.lintOnStart) {
          debug("Lint on start");
          await linter.lintAll();
        }
      });
      break;
    case "invalidate":
      enqueue(() => linter.invalidate(message.id));
      break;
    case "remove":
      enqueue(() => linter.remove(message.id));
      break;
    default: {
      message satisfies never;
      break;
    }
  }
});
