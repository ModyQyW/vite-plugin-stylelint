import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { normalizePath } from "@rollup/pluginutils";
import { createLogger, createServer } from "vite";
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
