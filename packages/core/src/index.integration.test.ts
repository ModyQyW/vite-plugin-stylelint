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
import type { ConfigEnv, Plugin, UserConfig } from "vite";
import { build, createLogger, createServer, normalizePath } from "vite";
import { beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { WS_OVERLAY_EVENT, WS_RUNTIME_LOADED_EVENT } from "./constants";
import type StylelintPluginFactory from "./index";
import { makeCountingStylelintSource } from "./test-fixtures";

// The worker path loads `worker.mjs` from next to the built entry, so these tests
// run the built package. `beforeAll` rebuilds it to keep dist in step with src.
const coreRoot = path.resolve(import.meta.dirname, "..");
const distEntry = path.join(coreRoot, "dist", "index.mjs");
const INVALID_OPTION_ERROR = /Invalid Option|Unexpected option value/u;

let StylelintPlugin: typeof StylelintPluginFactory;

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
  buildEnd?: () => Promise<void>;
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
  // Register before watchers or dev servers so LIFO teardown closes them first.
  onTestFinished(() => rm(dir, { force: true, recursive: true }));
  await Promise.all(
    Object.entries(files).map(async ([name, content]) => {
      const filePath = path.join(dir, name);
      await mkdir(path.dirname(filePath), { recursive: true });
      await writeFile(filePath, content);
    }),
  );
  return dir;
};

interface BuildEvent {
  code: string;
  error?: unknown;
}

interface BuildWatcher {
  close: () => Promise<void>;
  off: (event: "event", listener: (event: BuildEvent) => void) => void;
  on: (event: "event", listener: (event: BuildEvent) => void) => void;
}

const isBuildWatcher = (value: unknown): value is BuildWatcher =>
  typeof value === "object" &&
  value !== null &&
  "on" in value &&
  "off" in value &&
  "close" in value;

const makeNextBuild = (watcher: BuildWatcher) => () => {
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  watcher.on("event", function onEvent(event) {
    if (event.code === "BUNDLE_END" || event.code === "ERROR") {
      watcher.off("event", onEvent);
      if (event.code === "ERROR") {
        reject(event.error);
      } else {
        resolve();
      }
    }
  });
  return promise;
};

describe("plugin creation", () => {
  it("accepts an empty include pattern", () => {
    // The root is prefixed before `picomatch.makeRe`, which rejects an empty
    // pattern.
    expect(() =>
      StylelintPlugin({ include: ["", "src/**/*.css"], test: true }),
    ).not.toThrow();
  });

  it("decides apply from process.env.VITEST, not config.mode", () => {
    const applyPlugin = (plugin: Plugin, command: ConfigEnv["command"]) => {
      const hook = plugin.apply;
      if (typeof hook !== "function") {
        throw new Error("apply hook is not a function");
      }
      const config: UserConfig = { mode: "test" };
      const env: ConfigEnv = { command, mode: "test" };
      return hook(config, env);
    };
    const original = process.env.VITEST;
    try {
      delete process.env.VITEST;
      expect(applyPlugin(StylelintPlugin({}), "serve")).toBe(true);
      expect(applyPlugin(StylelintPlugin({ build: true }), "build")).toBe(true);
      expect(applyPlugin(StylelintPlugin({}), "build")).toBe(false);

      process.env.VITEST = "true";
      expect(applyPlugin(StylelintPlugin({}), "serve")).toBe(false);
      expect(applyPlugin(StylelintPlugin({ test: true }), "serve")).toBe(true);
    } finally {
      if (original === undefined) {
        delete process.env.VITEST;
      } else {
        process.env.VITEST = original;
      }
    }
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

  it("fails the build on an invalid Stylelint rule option", async () => {
    const dir = await makeProject({
      "src/main.js": 'import "./a.css";\n',
      "src/a.css": "a {\n  color: #fff;\n}\n",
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
            config: { rules: { "color-no-invalid-hex": "bogus" } },
            test: true,
          }),
        ],
        root: dir,
      }),
    ).rejects.toThrow(INVALID_OPTION_ERROR);
  });

  it("fails the build at startup when lintOnStart is true", async () => {
    const dir = await makeProject({
      "src/main.js": "",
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
            lintOnStart: true,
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

  it.each([
    ["formatter function", { formatter: () => "" }, "formatter"],
    [
      "customSyntax object",
      {
        customSyntax: {
          parse: () => {
            throw new Error("unused");
          },
        },
      },
      "customSyntax",
    ],
  ])(
    "rejects a non-cloneable %s with a clear option name",
    async (_, badOptions, optionName) => {
      const dir = await makeProject({
        "src/main.js": "",
        "src/a.css": "a {}\n",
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
              config: { rules: {} },
              lintInWorker: true,
              test: true,
              ...badOptions,
            }),
          ],
          root: dir,
        }),
      ).rejects.toThrow(
        new RegExp(
          `lintInWorker cannot pass non-cloneable option\\(s\\): ${optionName}`,
          "u",
        ),
      );
    },
  );

  it("loads a relative formatter path string inside the worker", async () => {
    const dir = await makeProject({
      "src/main.js": 'import "./a.css";\n',
      "src/a.css": "a {\n  color: #zzz;\n}\n",
      "formatter.mjs": `import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
export default (results) => {
  writeFileSync(
    fileURLToPath(new URL("./formatter-ran.txt", import.meta.url)),
    String(results.length),
  );
  return "";
};
`,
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
          config: { rules: { "color-no-invalid-hex": true } },
          formatter: "./formatter.mjs",
          lintInWorker: true,
          test: true,
        }),
      ],
      root: dir,
    });

    expect(await readFile(path.join(dir, "formatter-ran.txt"), "utf8")).toBe(
      "1",
    );
  });

  it("reports an unexpected worker exit once and recreates the worker", async () => {
    const dir = await makeProject({
      "src/a.css": "a {}\n",
      "flaky-stylelint.mjs": `import { existsSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const exitedMarker = fileURLToPath(new URL("./exited-once.txt", import.meta.url));
const lintMarker = fileURLToPath(new URL("./linted-once.txt", import.meta.url));

if (!existsSync(exitedMarker)) {
  writeFileSync(exitedMarker, "1");
  process.exit(1);
}

export default {
  formatters: { string: Promise.resolve(() => "") },
  lint: async (options) => {
    writeFileSync(lintMarker, "1");
    return { cwd: options.cwd ?? "", results: [], errored: false, report: "" };
  },
};
`,
    });
    const error = vi.fn();
    const warn = vi.fn();
    const plugin = StylelintPlugin({
      build: true,
      cache: false,
      lintInWorker: true,
      stylelintPath: "./flaky-stylelint.mjs",
      test: true,
    }) as unknown as CallablePlugin;
    plugin.configResolved?.({
      command: "build",
      logger: { error, warn },
      root: dir,
    });
    await plugin.buildStart?.();
    await vi.waitFor(() => {
      expect(error).toHaveBeenCalledWith(
        expect.stringContaining("exited unexpectedly with code 1"),
        expect.anything(),
      );
    });

    const { transform } = plugin;
    const runTransform =
      typeof transform === "function" ? transform : transform?.handler;
    await runTransform?.call(
      {},
      "",
      normalizePath(path.join(dir, "src/a.css")),
    );
    await plugin.buildEnd?.();

    expect(
      error.mock.calls.filter(([message]) =>
        String(message).includes("exited unexpectedly"),
      ),
    ).toHaveLength(1);
    expect(warn).not.toHaveBeenCalled();
    expect(await readFile(path.join(dir, "linted-once.txt"), "utf8")).toBe("1");
  });

  it("warns when a serve worker does not flush within 10 s", async () => {
    const dir = await makeProject({
      "src/a.css": "a {}\n",
      "hanging-stylelint.mjs": `export default {
  formatters: { string: Promise.resolve(() => "") },
  lint: () => new Promise(() => {}),
};
`,
    });
    const warn = vi.fn();
    const plugin = StylelintPlugin({
      cache: false,
      dev: true,
      lintInWorker: true,
      stylelintPath: "./hanging-stylelint.mjs",
      test: true,
    }) as unknown as CallablePlugin;
    plugin.configResolved?.({
      command: "serve",
      logger: { warn },
      root: dir,
    });
    await plugin.buildStart?.();
    const { transform } = plugin;
    const runTransform =
      typeof transform === "function" ? transform : transform?.handler;
    await runTransform?.call(
      {},
      "",
      normalizePath(path.join(dir, "src/a.css")),
    );

    vi.useFakeTimers();
    let ending: Promise<void> | undefined;
    try {
      ending = plugin.buildEnd?.();
      await vi.advanceTimersByTimeAsync(10_000);
    } finally {
      vi.useRealTimers();
    }
    await ending;

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("did not finish within 10 s"),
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

  it("stops the worker when a serve server closes even if build.watch is set", async () => {
    const dir = await makeProject({
      "src/a.css": "a { color: #fff; }\n",
    });
    const server = await createServer({
      build: { watch: {} },
      configFile: false,
      logLevel: "silent",
      plugins: [
        StylelintPlugin({
          cache: false,
          config: { rules: {} },
          lintInWorker: true,
          test: true,
        }),
      ],
      root: dir,
      server: { middlewareMode: true, ws: false },
    });
    await server.transformRequest("/src/a.css");
    await server.close();

    const activeWorkers = (
      process as unknown as {
        _getActiveHandles: () => Array<{ constructor?: { name?: string } }>;
      }
    )
      ._getActiveHandles()
      .filter((handle) => handle.constructor?.name === "Worker");
    expect(activeWorkers).toHaveLength(0);
  });

  it("does not emit overlay payloads from the worker in build mode", async () => {
    const dir = await makeProject({
      "formatter.mjs": "export default () => '';\n",
      "src/main.js": 'import "./a.css";\n',
      "src/a.css": "a { color: #zzz; }\n",
    });
    const plugin = StylelintPlugin({
      build: true,
      cache: false,
      config: { rules: { "color-no-invalid-hex": true } },
      customOverlay: true,
      formatter: "./formatter.mjs",
      lintInWorker: true,
      test: true,
    }) as unknown as CallablePlugin;
    const { handlers, sent, server } = fakeServer();
    plugin.configResolved?.({
      base: "/",
      command: "build",
      logger: createLogger("silent"),
      root: dir,
    });
    plugin.configureServer?.(server);
    handlers.get(WS_RUNTIME_LOADED_EVENT)?.();
    await plugin.buildStart?.();
    const { transform } = plugin;
    const runTransform =
      typeof transform === "function" ? transform : transform?.handler;
    await runTransform?.call(
      {},
      "",
      normalizePath(path.join(dir, "src/a.css")),
    );
    await plugin.buildEnd?.();
    expect(sent).toEqual([]);
  });
});

describe("watch lifecycle", () => {
  it("reuses the linter across watch rebuilds and resets scan caches", async () => {
    const root = await makeProject({
      "stylelint.mjs": makeCountingStylelintSource({
        initLog: "init.log",
        lintLog: "lint.log",
      }),
      "src/a.css": "a { color: #fff; }\n",
    });
    const entry = path.join(root, "src/a.css");
    const watcher = await build({
      build: { rolldownOptions: { input: entry }, watch: {} },
      configFile: false,
      logLevel: "silent",
      plugins: [
        StylelintPlugin({
          build: true,
          cache: false,
          include: ["src/**/*.css"],
          lintDirtyOnly: false,
          lintOnStart: true,
          stylelintPath: path.join(root, "stylelint.mjs"),
          test: true,
        }),
      ],
      root,
    });
    if (!isBuildWatcher(watcher)) {
      throw new Error("Vite did not start build watch mode");
    }
    onTestFinished(() => watcher.close());

    const nextBuild = makeNextBuild(watcher);

    await nextBuild();
    expect(
      (await readFile(path.join(root, "init.log"), "utf8")).trim().split("\n"),
    ).toHaveLength(1);
    const firstLints = (await readFile(path.join(root, "lint.log"), "utf8"))
      .trim()
      .split("\n");
    expect(firstLints).toHaveLength(1);

    const rebuilt = nextBuild();
    await writeFile(entry, "a { color: #000; }\n");
    await rebuilt;

    expect(
      (await readFile(path.join(root, "init.log"), "utf8")).trim().split("\n"),
    ).toHaveLength(1);
    const nextLints = (await readFile(path.join(root, "lint.log"), "utf8"))
      .trim()
      .split("\n");
    expect(nextLints).toHaveLength(2);
  });

  it("reuses one worker and stylelint instance across watch rebuilds", async () => {
    const root = await makeProject({
      "stylelint.mjs": makeCountingStylelintSource({
        initLog: "init.log",
        lintLog: "lint.log",
      }),
      "src/a.css": "a { color: #fff; }\n",
    });
    const entry = path.join(root, "src/a.css");
    const watcher = await build({
      build: { rolldownOptions: { input: entry }, watch: {} },
      configFile: false,
      logLevel: "silent",
      plugins: [
        StylelintPlugin({
          build: true,
          cache: false,
          include: ["src/**/*.css"],
          lintDirtyOnly: false,
          lintInWorker: true,
          lintOnStart: true,
          stylelintPath: path.join(root, "stylelint.mjs"),
          test: true,
        }),
      ],
      root,
    });
    if (!isBuildWatcher(watcher)) {
      throw new Error("Vite did not start build watch mode");
    }
    onTestFinished(() => watcher.close());

    const nextBuild = makeNextBuild(watcher);

    await nextBuild();
    expect(
      (await readFile(path.join(root, "init.log"), "utf8")).trim().split("\n"),
    ).toHaveLength(1);
    const firstLints = (await readFile(path.join(root, "lint.log"), "utf8"))
      .trim()
      .split("\n");
    expect(firstLints).toHaveLength(1);

    const rebuilt = nextBuild();
    await writeFile(entry, "a { color: #000; }\n");
    await rebuilt;

    expect(
      (await readFile(path.join(root, "init.log"), "utf8")).trim().split("\n"),
    ).toHaveLength(1);
    const nextLints = (await readFile(path.join(root, "lint.log"), "utf8"))
      .trim()
      .split("\n");
    expect(nextLints).toHaveLength(2);
  });
});

describe("main thread", () => {
  it("logs lint errors at serve startup without rejecting createServer", async () => {
    const dir = await makeProject({ "src/a.css": "a { color: #zzz; }\n" });
    const logger = createLogger("silent");
    const errors = vi.spyOn(logger, "error");
    const server = await createServer({
      configFile: false,
      customLogger: logger,
      plugins: [
        StylelintPlugin({
          cache: false,
          config: { rules: { "color-no-invalid-hex": true } },
          lintOnStart: true,
          test: true,
        }),
      ],
      root: dir,
      server: { middlewareMode: true, ws: false },
    });
    onTestFinished(() => server.close());

    expect(
      errors.mock.calls.some(([message]) =>
        String(message).includes("color-no-invalid-hex"),
      ),
    ).toBe(true);
  });

  it("injects the overlay preamble and serves the runtime module", async () => {
    const dir = await makeProject({
      "index.html": "<!doctype html><html><body></body></html>",
    });
    const server = await createServer({
      configFile: false,
      logLevel: "silent",
      plugins: [
        StylelintPlugin({
          cache: false,
          customOverlay: true,
          test: true,
        }),
      ],
      root: dir,
      server: { middlewareMode: true },
    });
    onTestFinished(() => server.close());

    const html = await server.transformIndexHtml(
      "/index.html",
      "<!doctype html><html><body></body></html>",
    );
    expect(html).toContain("/@vite-plugin-stylelint-runtime");
    expect(html).toContain("inject({ overlayConfig: true })");

    const runtime = await server.transformRequest(
      "/@vite-plugin-stylelint-runtime",
    );
    expect(runtime?.code).toContain("vite-plugin-stylelint-overlay");
  });

  it("reports a Stylelint start failure before the first lint", async () => {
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

  it("isolates errors across concurrent transforms in a batch", async () => {
    const dir = await makeProject({
      "src/bad.css": "a { color: #zzz; }\n",
      "src/bad2.css": "b { color: #yyy; }\n",
      "src/good.css": "c { color: #fff; }\n",
    });
    const server = await createServer({
      configFile: false,
      logLevel: "silent",
      plugins: [
        StylelintPlugin({
          cache: false,
          config: { rules: { "color-no-invalid-hex": true } },
          test: true,
        }),
      ],
      root: dir,
      server: { middlewareMode: true, ws: false },
    });
    onTestFinished(() => server.close());

    const [resBad, resGood] = await Promise.allSettled([
      server.transformRequest("/src/bad.css"),
      server.transformRequest("/src/good.css"),
    ]);
    expect(resBad.status).toBe("rejected");
    if (resBad.status === "rejected") {
      expect(String(resBad.reason)).toContain("#zzz");
    }
    expect(resGood.status).toBe("fulfilled");

    const server2 = await createServer({
      configFile: false,
      logLevel: "silent",
      plugins: [
        StylelintPlugin({
          cache: false,
          config: { rules: { "color-no-invalid-hex": true } },
          test: true,
        }),
      ],
      root: dir,
      server: { middlewareMode: true, ws: false },
    });
    onTestFinished(() => server2.close());

    const [resB1, resB2] = await Promise.allSettled([
      server2.transformRequest("/src/bad.css"),
      server2.transformRequest("/src/bad2.css"),
    ]);
    expect(resB1.status).toBe("rejected");
    expect(resB2.status).toBe("rejected");
    if (resB1.status === "rejected") {
      expect(String(resB1.reason)).toContain("#zzz");
    }
    if (resB2.status === "rejected") {
      expect(String(resB2.reason)).toContain("#yyy");
    }
    await expect(server2.transformRequest("/src/bad2.css")).rejects.toThrow(
      "#yyy",
    );
  });

  it("re-reports an unfixed error on repeated requests when lintDirtyOnly is false", async () => {
    const dir = await makeProject({
      "src/bad.css": "a { color: #zzz; }\n",
    });
    const server = await createServer({
      configFile: false,
      logLevel: "silent",
      plugins: [
        StylelintPlugin({
          cache: false,
          config: { rules: { "color-no-invalid-hex": true } },
          lintDirtyOnly: false,
          test: true,
        }),
      ],
      root: dir,
      server: { middlewareMode: true, ws: false },
    });
    onTestFinished(() => server.close());

    await expect(server.transformRequest("/src/bad.css")).rejects.toThrow(
      "color-no-invalid-hex",
    );
    await expect(server.transformRequest("/src/bad.css")).rejects.toThrow(
      "color-no-invalid-hex",
    );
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

  it.each([
    ["hmr", { hmr: false }],
    ["ws", { ws: false }],
  ])(
    "disables the overlay and warns when server.%s is false",
    (_, serverOptions) => {
      const warn = vi.fn();
      const plugin = StylelintPlugin({
        customOverlay: true,
        test: true,
      }) as unknown as CallablePlugin;
      plugin.configResolved?.({
        command: "serve",
        logger: { warn },
        root: "/tmp",
        server: serverOptions,
      });
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining("customOverlay needs Vite's WebSocket"),
      );
      expect(plugin.transformIndexHtml?.()).toBeUndefined();
    },
  );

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
    // Vite's watcher reports the change; the plugin drops the cached scan.
    handlers.get("watcher:all")?.("change", fileA);
    await runTransform?.call(context, "", fileA);

    const payload = sent.at(-1)?.payload as {
      results: { filePath: string }[];
    };
    expect(
      payload.results.map((result) => normalizePath(result.filePath)),
    ).toEqual([fileB]);
  });

  it("prefixes the runtime import with Vite base and serves it over HTTP", async () => {
    const dir = await makeProject({
      "index.html": "<!doctype html><html><head></head><body></body></html>",
    });
    const server = await createServer({
      base: "/sub/",
      configFile: false,
      logLevel: "silent",
      plugins: [
        StylelintPlugin({
          cache: false,
          customOverlay: true,
          test: true,
        }),
      ],
      root: dir,
      server: { port: 0 },
    });
    onTestFinished(() => server.close());
    await server.listen();
    const address = server.httpServer?.address();
    if (!address || typeof address === "string") {
      throw new Error("Server did not bind a TCP port");
    }
    const html = await (
      await fetch(`http://localhost:${address.port}/sub/`)
    ).text();
    expect(html).toContain("/sub/@vite-plugin-stylelint-runtime");
    const runtimeResponse = await fetch(
      `http://localhost:${address.port}/sub/@vite-plugin-stylelint-runtime`,
    );
    expect(runtimeResponse.status).toBe(200);
    expect(await runtimeResponse.text()).toContain(
      "vite-plugin-stylelint-overlay",
    );
  });

  it("shows invalidOptionWarnings in the custom overlay payload", async () => {
    const root = await makeProject({ "src/a.css": "a { color: #fff; }\n" });
    const plugin = StylelintPlugin({
      ...overlayOptions,
      config: { rules: { "color-no-invalid-hex": "bogus" } },
      lintOnStart: true,
    }) as unknown as CallablePlugin;
    plugin.configResolved?.({
      base: "/",
      command: "serve",
      logger: createLogger("silent"),
      root,
    });
    const { handlers, sent, server } = fakeServer();
    plugin.configureServer?.(server);
    handlers.get(WS_RUNTIME_LOADED_EVENT)?.();
    await plugin.buildStart?.();

    expect(sent).toHaveLength(1);
    const payload = sent[0]?.payload as {
      results: Array<{
        messages: Array<{ message: string; ruleId: string | null }>;
      }>;
    };
    expect(payload.results[0]?.messages).toEqual([
      expect.objectContaining({
        ruleId: "invalidOption",
        message: expect.stringMatching(INVALID_OPTION_ERROR),
      }),
    ]);
  });
});
