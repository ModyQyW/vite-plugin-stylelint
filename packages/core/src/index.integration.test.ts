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

// Relative patterns resolve against `process.cwd()`, which is the repo here.
// An absolute pattern selects the files of the temp project.
const srcPattern = (root: string) =>
  normalizePath(path.join(root, "src/**/*.css"));

afterEach(async () => {
  await Promise.all(
    createdDirs.map((dir) => rm(dir, { force: true, recursive: true })),
  );
  createdDirs.length = 0;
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
          cwd: dir,
          fix: true,
          include: srcPattern(dir),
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
          include: srcPattern(dir),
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
          include: srcPattern(dir),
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
