import { parentPort, workerData } from "node:worker_threads";
import debugWrap from "debug";
import { PLUGIN_NAME } from "./constants";
import { createLinter, type OverlayPayloadSink } from "./linter";
import type { StylelintPluginOptions, WorkerResponse } from "./types";

const debug = debugWrap(`${PLUGIN_NAME}:worker`);

const options = workerData.options as StylelintPluginOptions;

// Errors reach the main thread, which owns the logger. A failed Stylelint start
// rejects every later lint with the same error object. Send that error one time.
let lastError: unknown;
const postError = (error: unknown) => {
  if (error === lastError) {
    return;
  }
  lastError = error;
  const message = error instanceof Error ? error.message : String(error);
  parentPort?.postMessage({ type: "error", message } satisfies WorkerResponse);
};

// When the custom overlay is enabled, forward the structured payload to the
// main thread via parentPort; the main thread then pushes it over WebSocket to
// the browser. The terminal channel keeps using the legacy stdout path (no
// `emit` adapter → falls back to `log()`/`console.log`).
const onOverlayPayload: OverlayPayloadSink | undefined = options.customOverlay
  ? (payload) =>
      parentPort?.postMessage({
        type: "overlay-payload",
        payload,
      } satisfies WorkerResponse)
  : undefined;

// Worker emits to stdout only — no Vite PluginContext available here.
const linter = createLinter(options, { onOverlayPayload, onError: postError });

// this file needs to be compiled into cjs, which doesn't support top-level await.
// lint/lintAll internally await their own ready promise, so we fire and forget here.
// Each call gets a `.catch` because a rejected `ready` (e.g. Stylelint missing)
// would otherwise become an unhandled rejection and silently kill the worker.
debug("==== worker start ====");
if (options.lintOnStart) {
  debug("Lint on start");
  linter.lintAll().catch(postError);
}

parentPort?.on("message", (id: string) => {
  debug("==== message event ====");
  debug(`id: ${id}`);
  linter.lint(id).catch(postError);
});
