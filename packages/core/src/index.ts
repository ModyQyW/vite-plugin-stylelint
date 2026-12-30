import { existsSync, readFileSync } from "node:fs";
import { dirname, extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import { createDebug } from "obug";
import type * as Vite from "vite";
import { composePreambleCode } from "./client/preamble";
import {
  PLUGIN_NAME,
  RUNTIME_CLIENT_RUNTIME_PATH,
  WS_OVERLAY_EVENT,
  WS_RUNTIME_LOADED_EVENT,
} from "./constants";
import type { EmitFn, Linter, LinterContext } from "./linter";
import { createLinter } from "./linter";
import { deserializeError } from "./serialized-error";
import type {
  OverlayPayload,
  StylelintPluginUserOptions,
  WorkerRequest,
  WorkerResponse,
} from "./types";
import { getOptions, toRootFilterRegExps } from "./utils";

const debug = createDebug(PLUGIN_NAME);
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ext = extname(__filename);

// Grace window before declaring the environment unsupported. `lintOnStart` lints
// in buildStart, before the browser requests index.html, so a push can legitimately
// precede the runtime ping. 2s covers normal browser load + WS round-trip; if no
// client pings by then, the environment is treated as DOM-less (mini-program/SSR).
const OVERLAY_DEGRADE_GRACE_MS = 2000;

// The runtime is pre-built to a standalone browser ESM bundle and inlined at
// runtime via fs.readFileSync so the plugin needs no extra served file. This
// mirrors vite-plugin-checker's approach (without its separate runtime package).
// The build emits `dist/client-runtime.js` (ESM); the filename is fixed by the
// tsdown entry key and is the same regardless of how the plugin itself is loaded.
const RUNTIME_DIST_FILENAME = "client-runtime.js";
const RUNTIME_DIST_PATH = resolve(__dirname, RUNTIME_DIST_FILENAME);
let cachedRuntimeCode: string | undefined;
const getRuntimeCode = (): string => {
  if (cachedRuntimeCode) {
    return cachedRuntimeCode;
  }
  if (existsSync(RUNTIME_DIST_PATH)) {
    cachedRuntimeCode = `${readFileSync(RUNTIME_DIST_PATH, "utf-8")}\n`;
    return cachedRuntimeCode;
  }
  throw new Error(
    `[${PLUGIN_NAME}] custom overlay runtime bundle not found at ${RUNTIME_DIST_PATH}. ` +
      "Run the build before using customOverlay.",
  );
};

const wrapVirtualPrefix = (id: string) => `\0${id}`;

// Derive the worker env so its color support matches the main thread.
// picocolors/chalk check `process.stdout.isTTY` and `FORCE_COLOR` at module
// load; inside a worker stdout is a pipe (not a TTY), so without this the
// worker's formatted output loses color. Respect explicit user overrides
// (NO_COLOR / FORCE_COLOR) and only force color on when the parent is a TTY;
// otherwise leave the env untouched so worker behavior tracks the parent.
const getWorkerEnv = () => {
  if (process.env.NO_COLOR || process.env.FORCE_COLOR !== undefined) {
    return { ...process.env };
  }
  if (process.stdout.isTTY) {
    return { ...process.env, FORCE_COLOR: "1" };
  }
  return { ...process.env };
};

// How long `buildEnd` waits for the worker to finish its lint queue. A lint or a
// formatter that never settles must not stop the build from closing. On dev
// server shutdown there is no build to protect, so the wait is much shorter.
const WORKER_FLUSH_TIMEOUT_MS = 120_000;
const DEV_WORKER_FLUSH_TIMEOUT_MS = 10_000;

// `buildEnd` must not stop the worker while it still runs lint jobs, or their
// results are lost. Send a flush message, wait for the reply, then stop it.
// Resolves `false` when the wait reaches `timeoutMs`.
// `Promise.withResolvers` needs Node 22; the published package starts at Node 20.19.
const flushWorker = (target: Worker, timeoutMs: number) =>
  new Promise<boolean>((finish) => {
    const settle = (flushed: boolean) => {
      clearTimeout(timer);
      target.off("message", onMessage);
      target.off("error", onStop);
      target.off("exit", onStop);
      finish(flushed);
    };
    const onStop = () => settle(true);
    const onMessage = (message: WorkerResponse) => {
      if (message.type === "flushed") {
        settle(true);
      }
    };
    const timer = setTimeout(() => settle(false), timeoutMs);
    target.on("message", onMessage);
    target.once("error", onStop);
    target.once("exit", onStop);
    target.postMessage({ type: "flush" } satisfies WorkerRequest);
  });

export default function StylelintPlugin(
  userOptions: StylelintPluginUserOptions = {},
): Vite.Plugin {
  const resolvedOptions = getOptions(userOptions);
  const options = resolvedOptions.plugin;
  const customOverlayEnabled = options.customOverlay !== false;
  let overlayActive = customOverlayEnabled;

  let worker: Worker | undefined;
  let workerOptionsValidated = false;
  const terminatingWorkers = new WeakSet<Worker>();
  let linter: Linter | undefined;
  // Build watch keeps one linter and worker alive between rebuilds.
  let isWatchMode = false;
  // Vite logger captured in configResolved; reused by the worker path's emit.
  let logger: Vite.Logger | undefined;
  // Dev server captured in configureServer; used by the worker path to push
  // overlay payloads (the worker's buildStart can run before configureServer
  // completes, hence the late-binding reference).
  let devServerRef: Vite.ViteDevServer | undefined;
  // Captured in configResolved; the custom overlay only applies in serve.
  let command: "serve" | "build" | undefined;
  // Captured in configResolved; prefixes the virtual runtime import path.
  let resolvedBase = "/";
  // Captured in configResolved; include/exclude and Stylelint resolve against it.
  let resolvedRoot: string | undefined;
  // The `transform` hook filter. Vite and Rolldown read it after
  // `configResolved`, so that hook can replace the patterns for the Vite root.
  // Until then, the patterns resolve against `process.cwd()`, as the linter does
  // without a root.
  const transformIdFilter: { include?: RegExp[]; exclude?: RegExp[] } = {};
  const setTransformIdFilter = (root: string) => {
    transformIdFilter.include = toRootFilterRegExps(options.include, root);
    transformIdFilter.exclude = toRootFilterRegExps(options.exclude, root);
  };
  setTransformIdFilter(process.cwd());

  // Overlay handshake state, scoped per plugin instance.
  let runtimeLoaded = false;
  // Set when an HTML entry is served. The degrade timer waits for it, because a
  // browser that opens after `vite dev` starts is not a DOM-less environment.
  let pageServed = false;
  let degraded = false;
  let warnedDegraded = false;
  // Buffered payload pushed before the runtime pinged; replayed on ping.
  let pendingPayload: OverlayPayload | undefined;
  // Timer for the lazy degrade decision; cleared once the runtime pings.
  let degradeTimer: ReturnType<typeof setTimeout> | undefined;

  // No ping within the grace window after an HTML entry is served means the
  // runtime cannot load (CSP, script error, DOM-less SSR). Warn once and stop
  // pushing; a ping that arrives later resumes pushes.
  const scheduleDegrade = () => {
    if (runtimeLoaded || degraded || degradeTimer) {
      return;
    }
    degradeTimer = setTimeout(() => {
      degradeTimer = undefined;
      if (runtimeLoaded) {
        return;
      }
      degraded = true;
      if (!warnedDegraded) {
        warnedDegraded = true;
        logger?.warn(
          `[${PLUGIN_NAME}] custom overlay runtime did not load after index.html was served. ` +
            "Check the browser console for a blocked or failed script. " +
            "Falling back to terminal-only output. Set customOverlay: false to silence this.",
        );
      }
    }, OVERLAY_DEGRADE_GRACE_MS);
  };

  const pushOverlay = (
    server: Vite.ViteDevServer,
    payload: OverlayPayload | undefined,
  ) => {
    if (!overlayActive) {
      return;
    }
    pendingPayload = payload;
    if (degraded) {
      return;
    }
    if (runtimeLoaded) {
      server.ws.send(WS_OVERLAY_EVENT, payload);
      return;
    }
    if (pageServed) {
      scheduleDegrade();
    }
  };

  // A payload can arrive before `configureServer` runs. Keep it until the
  // runtime asks for it.
  const routeOverlayPayload = (payload: OverlayPayload | undefined) => {
    if (devServerRef) {
      pushOverlay(devServerRef, payload);
    } else {
      pendingPayload = payload;
    }
  };

  // serve + customOverlay: print Stylelint's formatted output to the terminal once.
  // The `string` formatter already emits ANSI codes, and Vite's logger would wrap
  // them in another color layer, so the text goes straight to console.log.
  // `context.error/warn` stays unused here: it would trigger the native overlay
  // that customOverlay replaces, and print the result a second time.
  const makeEmit =
    (): EmitFn =>
    ({ formattedText }) => {
      console.log("");
      console.log(formattedText);
    };

  // Vite's logger prints only the message string, so append the cause chain
  // here or a wrapped Stylelint start failure hides the useful part.
  const formatErrorMessage = (error: Error): string => {
    const parts = [error.message];
    const seen = new Set<unknown>([error]);
    let cause: unknown = error.cause;
    while (cause !== undefined && parts.length < 5 && !seen.has(cause)) {
      seen.add(cause);
      parts.push(cause instanceof Error ? cause.message : String(cause));
      cause = cause instanceof Error ? cause.cause : undefined;
    }
    return parts.join(": ");
  };

  // Stylelint start failures must reach the terminal even when no lint runs yet.
  const reportedErrors = new WeakSet<object>();
  const reportError = (error: unknown) => {
    if (typeof error === "object" && error !== null) {
      if (reportedErrors.has(error)) {
        return;
      }
      reportedErrors.add(error);
    }
    const normalized =
      error instanceof Error ? error : new Error(String(error));
    const message = `[${PLUGIN_NAME}] ${formatErrorMessage(normalized)}`;
    if (logger) {
      logger.error(message, { error: normalized });
    } else {
      console.error(message, normalized);
    }
  };

  // A dev startup lint runs in the serve `buildStart` hook, where a real Vite
  // PluginContext error() throws and rejects createServer. Route it through the
  // logger instead so the server still starts and prints the lint problems.
  const makeLogContext = (): LinterContext | undefined => {
    if (!logger) {
      return undefined;
    }
    const currentLogger = logger;
    return {
      error: (text) => currentLogger.error(text),
      warn: (text) => currentLogger.warn(text),
    };
  };

  const stopWorker = async () => {
    const currentWorker = worker;
    if (!currentWorker) {
      return;
    }
    worker = undefined;
    terminatingWorkers.add(currentWorker);
    await currentWorker.terminate();
  };

  // Lazily create the worker so a crashed worker is replaced on the next lint.
  const ensureWorker = () => {
    if (worker) {
      return worker;
    }
    if (!workerOptionsValidated) {
      const blocked = Object.entries({
        ...resolvedOptions.plugin,
        ...resolvedOptions.stylelint,
      })
        .filter(([, value]) => {
          try {
            structuredClone(value);
            return false;
          } catch {
            return true;
          }
        })
        .map(([key]) => key);
      if (blocked.length > 0) {
        throw new Error(
          `[${PLUGIN_NAME}] lintInWorker cannot pass non-cloneable option(s): ${blocked.join(", ")}. ` +
            "Use module path strings instead of functions or objects with functions, or disable lintInWorker.",
        );
      }
      workerOptionsValidated = true;
    }
    debug("Initialize worker");
    const createdWorker = new Worker(resolve(__dirname, `worker${ext}`), {
      workerData: {
        options: resolvedOptions,
        overlayActive: overlayActive && command === "serve",
        root: resolvedRoot,
      },
      // Worker stdout is a pipe, not a TTY, so picocolors/chalk disable color
      // at module load. Forward the main thread's color support so worker
      // output matches the main-thread path. Only force color when the main
      // thread itself supports it — never override an explicit user override
      // (NO_COLOR / FORCE_COLOR) or a non-TTY/CI parent.
      env: getWorkerEnv(),
    });
    let failed = false;
    createdWorker.on("message", (message: WorkerResponse) => {
      if (message.type === "error") {
        reportError(deserializeError(message.error));
        return;
      }
      // Route overlay payloads through pushOverlay so worker payloads get
      // the same grace window, degrade and replay logic as the main thread.
      if (message.type === "overlay-payload") {
        routeOverlayPayload(message.payload);
      }
    });
    createdWorker.on("error", (error) => {
      failed = true;
      reportError(error);
    });
    createdWorker.on("exit", (code) => {
      if (worker === createdWorker) {
        worker = undefined;
      }
      if (!(failed || terminatingWorkers.has(createdWorker)) && code !== 0) {
        reportError(
          new Error(
            `[${PLUGIN_NAME}] the lint worker exited unexpectedly with code ${code}.`,
          ),
        );
      }
    });
    worker = createdWorker;
    return createdWorker;
  };

  const plugin: Vite.Plugin = {
    name: PLUGIN_NAME,
    apply(_config, { command: applyCommand }) {
      debug("==== apply hook ====");
      // Vitest sets VITEST=true before it loads the config. Do not treat a
      // regular `vite --mode test` run as a Vitest process.
      if (process.env.VITEST) {
        return options.test;
      }
      const shouldApply =
        (applyCommand === "serve" && options.dev) ||
        (applyCommand === "build" && options.build);
      debug(`should apply this plugin: ${shouldApply}`);
      return shouldApply;
    },
    configResolved(config) {
      // Resolve the logger and command early so hooks can use them. Vite 8's
      // Environment type has no `command` field; capture it from the config.
      ({ logger, command } = config);
      resolvedBase = config.base || "/";
      isWatchMode = command === "build" && Boolean(config.build?.watch);
      // include/exclude and the Stylelint `cwd` resolve against the Vite root.
      resolvedRoot = config.root;
      setTransformIdFilter(config.root);
      if (
        customOverlayEnabled &&
        command === "serve" &&
        (config.server?.hmr === false || config.server?.ws === false)
      ) {
        overlayActive = false;
        logger?.warn(
          `[${PLUGIN_NAME}] customOverlay needs Vite's WebSocket, but server.hmr or server.ws is disabled. Falling back to Vite's native overlay or terminal output. Set customOverlay: false to silence this.`,
        );
      }
    },
    configureServer(server) {
      devServerRef = server;
      // A deleted file or directory loses its overlay entry in both modes. A
      // changed file that `include` matches starts a new full-project scan.
      server.watcher.on("all", (event, file) => {
        const removed = event === "unlink" || event === "unlinkDir";
        if (options.lintInWorker) {
          worker?.postMessage(
            removed
              ? ({ type: "remove", id: file } satisfies WorkerRequest)
              : ({ type: "invalidate", id: file } satisfies WorkerRequest),
          );
          return;
        }
        if (removed) {
          linter?.remove(file);
        } else {
          linter?.invalidate(file);
        }
      });
      if (!overlayActive) {
        return;
      }
      // Listen for the runtime-loaded ping; gate pushes on it.
      server.ws.on(WS_RUNTIME_LOADED_EVENT, () => {
        runtimeLoaded = true;
        // A ping proves a browser exists; resume pushes after an early degrade.
        degraded = false;
        if (degradeTimer) {
          clearTimeout(degradeTimer);
          degradeTimer = undefined;
        }
        if (pendingPayload !== undefined) {
          server.ws.send(WS_OVERLAY_EVENT, pendingPayload);
        }
      });
    },
    async buildStart() {
      debug("==== buildStart hook ====");
      // initialize worker
      if (options.lintInWorker) {
        const currentWorker = ensureWorker();
        currentWorker.postMessage({ type: "reset" } satisfies WorkerRequest);
        return;
      }
      // initialize linter
      if (linter) {
        linter.reset();
      } else {
        debug("Initial Stylelint");
        // serve + customOverlay: use the console emit adapter so the native
        // overlay is replaced. Build mode keeps native context.error (no adapter).
        const useCustomOverlayInServe = overlayActive && command === "serve";
        linter = createLinter(
          resolvedOptions,
          {
            emit: useCustomOverlayInServe ? makeEmit() : undefined,
            onOverlayPayload: useCustomOverlayInServe
              ? routeOverlayPayload
              : undefined,
            onError: reportError,
          },
          resolvedRoot,
        );
      }
      // lint on start if needed
      if (options.lintOnStart) {
        debug("Lint on start");
        if (command === "serve") {
          try {
            await linter.lintAll(makeLogContext());
          } catch (error) {
            reportError(error);
          }
        } else {
          await linter.lintAll(this);
        }
      }
    },
    resolveId(id) {
      if (id === RUNTIME_CLIENT_RUNTIME_PATH) {
        return wrapVirtualPrefix(id);
      }
    },
    load(id) {
      if (id === wrapVirtualPrefix(RUNTIME_CLIENT_RUNTIME_PATH)) {
        return getRuntimeCode();
      }
    },
    transformIndexHtml() {
      // Only inject in serve (dev). Build mode produces static output and the
      // overlay is a dev feedback tool; build keeps native context.error.
      if (!overlayActive) {
        return;
      }
      if (command !== "serve") {
        return;
      }
      // The runtime loads only after a page is served; start the degrade window here.
      pageServed = true;
      scheduleDegrade();
      return [
        {
          tag: "script",
          attrs: { type: "module" },
          children: composePreambleCode({
            base: resolvedBase,
            overlayConfig: options.customOverlay,
          }),
        },
      ];
    },
    // The hook filter keeps the transform hook in Rust: the JavaScript side runs
    // only for a matching module.
    transform: {
      filter: { id: transformIdFilter },
      async handler(_, id) {
        debug("==== transform hook ====");
        debug(`id: ${id}`);
        // @ts-expect-error It seems to be a bug of Rolldown's type definition.
        const watchIds = this.getWatchFiles ? this.getWatchFiles() : [];
        debug(`watchIds: ${watchIds}`);
        const ids = [id, ...watchIds];
        debug(`ids: ${ids}`);
        // worker
        if (options.lintInWorker) {
          const currentWorker = ensureWorker();
          currentWorker.postMessage({
            type: "lint",
            ids,
          } satisfies WorkerRequest);
          return;
        }
        // no worker
        if (!linter) {
          return;
        }
        return await linter.lint(ids, this); // use transform hook context
      },
    },
    async closeBundle() {
      // Stop the degrade timer when the server closes.
      if (degradeTimer) {
        clearTimeout(degradeTimer);
        degradeTimer = undefined;
      }
      if (!isWatchMode) {
        await stopWorker();
      }
    },
    async buildEnd() {
      debug("==== buildEnd hook ====");
      const currentWorker = worker;
      if (!currentWorker) {
        return;
      }
      if (currentWorker.threadId === -1) {
        if (worker === currentWorker) {
          worker = undefined;
        }
        return;
      }
      const timeoutMs =
        command === "serve"
          ? DEV_WORKER_FLUSH_TIMEOUT_MS
          : WORKER_FLUSH_TIMEOUT_MS;
      const flushed = await flushWorker(currentWorker, timeoutMs);
      if (!flushed) {
        logger?.warn(
          `[${PLUGIN_NAME}] the lint worker did not finish within ${timeoutMs / 1000} s. ` +
            "The plugin stopped it. Some lint results can be missing.",
        );
      }
      // Watch mode keeps the worker alive for the next rebuild. A worker that
      // timed out is stopped so the next rebuild can start a fresh one.
      if (flushed && isWatchMode) {
        return;
      }
      if (worker === currentWorker) {
        worker = undefined;
      }
      terminatingWorkers.add(currentWorker);
      await currentWorker.terminate();
    },
  };

  return Object.assign(plugin, {
    async closeWatcher() {
      if (degradeTimer) {
        clearTimeout(degradeTimer);
        degradeTimer = undefined;
      }
      await stopWorker();
    },
  });
}

export type {
  CustomOverlayOptions,
  FilterPattern,
  StylelintPluginOptions,
  StylelintPluginUserOptions,
  ThemeKey,
} from "./types";
