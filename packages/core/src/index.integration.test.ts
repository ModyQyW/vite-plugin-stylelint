import { execFileSync } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { normalizePath } from "@rollup/pluginutils";
import { build, createLogger, createServer } from "vite";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { WS_OVERLAY_EVENT, WS_RUNTIME_LOADED_EVENT } from "./constants";
import type StylelintPluginFactory from "./index";

// The worker path loads `worker.mjs` from next to the built entry, so these tests
// run the built package. `beforeAll` rebuilds it to keep dist in step with src.
const coreRoot = path.resolve(import.meta.dirname, "..");
const distEntry = path.join(coreRoot, "dist", "index.mjs");

let StylelintPlugin: typeof StylelintPluginFactory;
const createdDirs: string[] = [];

beforeAll(async () => {
  execFileSync("pnpm", ["exec", "tsdown"], {
    cwd: coreRoot,
    shell: process.platform === "win32",
    stdio: "ignore",
  });
  // Built here, so a static import cannot work.
  const module = (await import(pathToFileURL(distEntry).href)) as {
    default: typeof StylelintPluginFactory;
  };
  StylelintPlugin = module.default;
}, 120_000);

// These hooks are plain functions here. The test calls them in a chosen order
// and checks the result, without a full Vite server.
interface CallablePlugin {
  buildStart?: () => Promise<void>;
  closeBundle?: () => void;
  configResolved?: (config: unknown) => void;
  configureServer?: (server: unknown) => void;
  transform?:
    | ((code: unknown, id: string) => Promise<void>)
    | { handler: (code: unknown, id: string) => Promise<void> };
  transformIndexHtml?: () => unknown;
}

// Stylelint options shared by the overlay tests. An empty formatter keeps the
// test output clean; the overlay reads the structured results, not the text.
const overlayOptions = {
  cache: false,
  config: { rules: { "color-no-invalid-hex": true } },
  customOverlay: true,
  formatter: () => "",
  test: true,
};

const makeProject = async (files: Record<string, string>) => {
  // Vite module ids use the real path. On macOS `tmpdir()` is a symlink under `/var`.
  const dir = await mkdtemp(
    path.join(await realpath(tmpdir()), "vite-plugin-stylelint-index-"),
  );
  createdDirs.push(dir);
  await Promise.all(
    Object.entries(files).map(async ([name, content]) => {
      const filePath = path.join(dir, name);
      await mkdir(path.dirname(filePath), { recursive: true });
      await writeFile(filePath, content);
    }),
  );
  return dir;
};

afterEach(async () => {
  await Promise.all(
    createdDirs.map((dir) => rm(dir, { force: true, recursive: true })),
  );
  createdDirs.length = 0;
});

describe("plugin creation", () => {
  it("accepts an empty include pattern", () => {
    // The root is prefixed before `picomatch.makeRe`, which rejects an empty
    // pattern.
    expect(() =>
      StylelintPlugin({ include: ["", "src/**/*.css"], test: true }),
    ).not.toThrow();
  });
});

describe("Vite build", () => {
  it("lints the files under the Vite root with the default include", async () => {
    // The cwd is this repository; a default include resolved from it would
    // select nothing in the temp project and the build would pass silently.
    const dir = await makeProject({
      "src/main.js": 'import "./a.css";\n',
      "src/a.css": "a {\n  color: #zzz;\n}\n",
    });
    await expect(
      build({
        build: {
          rolldownOptions: { input: path.join(dir, "src/main.js") },
          write: false,
        },
        configFile: false,
        logLevel: "silent",
        plugins: [
          StylelintPlugin({
            build: true,
            cache: false,
            config: { rules: { "color-no-invalid-hex": true } },
            test: true,
          }),
        ],
        root: dir,
      }),
    ).rejects.toThrow("color-no-invalid-hex");
  });

  // Vite adds a query to a style module id. The hook filter and the linter
  // filter must still select the file.
  it.each([
    ["a CSS module with ?inline", 'import "./a.css?inline";\n', []],
    [
      "a Vue style block with ?type=style",
      // A query that does not end in a style extension.
      'import "./App.vue?type=style";\n',
      // Stands in for @vitejs/plugin-vue, which serves the style block.
      [
        {
          name: "fake-sfc",
          load: (id: string) => (id.includes(".vue?") ? "" : undefined),
        },
      ],
    ],
  ])("lints %s", async (_, main, plugins) => {
    const dir = await makeProject({
      "src/main.js": main,
      "src/a.css": "a {\n  color: #zzz;\n}\n",
      "src/App.vue": "a {\n  color: #zzz;\n}\n",
    });
    await expect(
      build({
        build: {
          rolldownOptions: { input: path.join(dir, "src/main.js") },
          write: false,
        },
        configFile: false,
        logLevel: "silent",
        plugins: [
          ...plugins,
          StylelintPlugin({
            build: true,
            cache: false,
            config: { rules: { "color-no-invalid-hex": true } },
            test: true,
          }),
        ],
        root: dir,
      }),
    ).rejects.toThrow("color-no-invalid-hex");
  });
});

describe("worker", () => {
  it("finishes its lint jobs before the build ends", async () => {
    const dir = await makeProject({
      "src/main.js": 'import "./a.css";\n',
      "src/a.css": "a {\n  color: #FFFFFF;\n}\n",
    });
    await build({
      build: {
        rolldownOptions: { input: path.join(dir, "src/main.js") },
        write: false,
      },
      configFile: false,
      logLevel: "silent",
      plugins: [
        StylelintPlugin({
          build: true,
          cache: false,
          config: { rules: { "color-hex-length": "short" } },
          fix: true,
          lintInWorker: true,
          test: true,
        }),
      ],
      root: dir,
    });

    // No wait: `buildEnd` stops the worker only after its queue drains, so the
    // fix is on disk when `build` returns.
    expect(await readFile(path.join(dir, "src/a.css"), "utf8")).toBe(
      "a {\n  color: #FFF;\n}\n",
    );
  });

  it("reports a Stylelint start failure through the logger once", async () => {
    const dir = await makeProject({
      "src/main.js": 'import "./a.css";\nimport "./b.css";\n',
      "src/a.css": "a {}\n",
      "src/b.css": "b {}\n",
    });
    const logger = createLogger("silent");
    const errors = vi.spyOn(logger, "error");
    await build({
      build: {
        rolldownOptions: { input: path.join(dir, "src/main.js") },
        write: false,
      },
      configFile: false,
      customLogger: logger,
      plugins: [
        StylelintPlugin({
          build: true,
          lintInWorker: true,
          stylelintPath: path.join(dir, "missing-stylelint.mjs"),
          test: true,
        }),
      ],
      root: dir,
    });

    // The start failure rejects every lint with the same error. Report it once.
    expect(
      errors.mock.calls.filter(([message]) =>
        String(message).includes("Failed to initialize Stylelint"),
      ),
    ).toHaveLength(1);
  });
});

describe("main thread", () => {
  it("reports a Stylelint start failure before the first lint", async ({
    onTestFinished,
  }) => {
    const dir = await makeProject({ "src/a.css": "a {}\n" });
    const logger = createLogger("silent");
    const errors = vi.spyOn(logger, "error");
    const server = await createServer({
      configFile: false,
      customLogger: logger,
      plugins: [
        StylelintPlugin({
          stylelintPath: path.join(dir, "missing-stylelint.mjs"),
          test: true,
        }),
      ],
      root: dir,
      server: { middlewareMode: true, ws: false },
    });
    onTestFinished(() => server.close());

    await vi.waitFor(() => {
      expect(errors).toHaveBeenCalledWith(
        expect.stringContaining("Failed to initialize Stylelint"),
        expect.anything(),
      );
    });
  });
});

// A fake dev server that records overlay pushes and keeps the hook handlers.
const fakeServer = () => {
  const sent: { event: string; payload: unknown }[] = [];
  const handlers = new Map<string, (...args: unknown[]) => void>();
  const server = {
    watcher: {
      on: (event: string, handler: (...args: unknown[]) => void) => {
        handlers.set(`watcher:${event}`, handler);
      },
    },
    ws: {
      on: (event: string, handler: (...args: unknown[]) => void) => {
        handlers.set(event, handler);
      },
      send: (event: string, payload: unknown) => {
        sent.push({ event, payload });
      },
    },
  };
  return { handlers, sent, server };
};

describe("custom overlay", () => {
  it("keeps a payload that arrives before the dev server", async () => {
    const root = await makeProject({ "src/a.css": "a { color: #zzz; }\n" });
    const plugin = StylelintPlugin({
      ...overlayOptions,
      lintOnStart: true,
    }) as unknown as CallablePlugin;
    plugin.configResolved?.({
      command: "serve",
      logger: createLogger("silent"),
      root,
    });

    // A lint can finish before `configureServer` runs.
    await plugin.buildStart?.();

    const { handlers, sent, server } = fakeServer();
    plugin.configureServer?.(server);
    handlers.get(WS_RUNTIME_LOADED_EVENT)?.();

    expect(sent).toEqual([
      {
        event: WS_OVERLAY_EVENT,
        payload: {
          results: [expect.objectContaining({ filePath: expect.any(String) })],
        },
      },
    ]);
  });

  it("starts the degrade window only after a page is served", () => {
    vi.useFakeTimers();
    try {
      const warn = vi.fn();
      const plugin = StylelintPlugin({
        customOverlay: true,
        test: true,
      }) as unknown as CallablePlugin;
      plugin.configResolved?.({
        command: "serve",
        logger: { warn },
        root: "/tmp",
      });
      plugin.transformIndexHtml?.();
      vi.advanceTimersByTime(3000);
      expect(warn).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops the degrade warning when the server closes early", () => {
    vi.useFakeTimers();
    try {
      const warn = vi.fn();
      const plugin = StylelintPlugin({
        customOverlay: true,
        test: true,
      }) as unknown as CallablePlugin;
      plugin.configResolved?.({
        command: "serve",
        logger: { warn },
        root: "/tmp",
      });
      plugin.transformIndexHtml?.();
      plugin.closeBundle?.();
      vi.advanceTimersByTime(3000);
      expect(warn).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("drops the overlay entry of a deleted file", async () => {
    const root = await makeProject({ "src/a.css": "a { color: #zzz; }\n" });
    const plugin = StylelintPlugin(overlayOptions) as unknown as CallablePlugin;
    plugin.configResolved?.({
      command: "serve",
      logger: createLogger("silent"),
      root,
    });
    await plugin.buildStart?.();

    const { handlers, sent, server } = fakeServer();
    plugin.configureServer?.(server);
    handlers.get(WS_RUNTIME_LOADED_EVENT)?.();

    const file = normalizePath(path.join(root, "src/a.css"));
    // The hook is an object with a filter and a handler.
    const { transform } = plugin;
    const runTransform =
      typeof transform === "function" ? transform : transform?.handler;
    await runTransform?.call({}, "", file);
    expect(sent.at(-1)?.payload).toBeDefined();

    handlers.get("watcher:all")?.("unlink", file);
    expect(sent.at(-1)?.payload).toBeUndefined();
  });

  it("clears the entry of a fixed file while another file still reports", async () => {
    const root = await makeProject({
      "src/a.css": "a { color: #zzz; }\n",
      "src/b.css": "b { color: #yyy; }\n",
    });
    // A dirty-only batch: a transform lints its module with its watch files.
    const plugin = StylelintPlugin({
      ...overlayOptions,
      lintDirtyOnly: true,
    }) as unknown as CallablePlugin;
    plugin.configResolved?.({
      command: "serve",
      logger: createLogger("silent"),
      root,
    });
    await plugin.buildStart?.();
    const { handlers, sent, server } = fakeServer();
    plugin.configureServer?.(server);
    handlers.get(WS_RUNTIME_LOADED_EVENT)?.();

    const fileA = normalizePath(path.join(root, "src/a.css"));
    const fileB = normalizePath(path.join(root, "src/b.css"));
    const context = { getWatchFiles: () => [fileB] };
    const { transform } = plugin;
    const runTransform =
      typeof transform === "function" ? transform : transform?.handler;
    await runTransform?.call(context, "", fileA);
    await writeFile(fileA, "a { color: #fff; }\n");
    await runTransform?.call(context, "", fileA);

    const payload = sent.at(-1)?.payload as {
      results: { filePath: string }[];
    };
    expect(
      payload.results.map((result) => normalizePath(result.filePath)),
    ).toEqual([fileB]);
  });
});
