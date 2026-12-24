import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { normalizePath } from "vite";
import { afterEach, describe, expect, it } from "vitest";
import { createLinter } from "./linter";
import { getOptions } from "./utils";

// Runs against the real Stylelint installed in this workspace, so a breaking
// change in the Node API surface (option names, formatter lookup, result shape)
// fails here instead of in a user's build.
const dirs: string[] = [];
const INVALID_OPTION_ERROR = /Invalid Option|Unexpected option value/u;
const INVALID_FORMATTER_ERROR =
  /Invalid formatter "does-not-exist"\. Use one of .*"compact"/u;
const FORMATTER_NOT_FUNCTION_ERROR = /does not export a function/u;

const makeProject = async (files: Record<string, string>) => {
  const dir = await mkdtemp(join(tmpdir(), "vite-plugin-stylelint-"));
  dirs.push(dir);
  await Promise.all(
    Object.entries(files).map(async ([name, content]) => {
      const filePath = join(dir, name);
      await mkdir(dirname(filePath), { recursive: true });
      await writeFile(filePath, content);
    }),
  );
  return dir;
};

// No `include` and no `cwd`: both default to the Vite root.
const lintProject = async (dir: string) => {
  const emitted: string[] = [];
  const linter = createLinter(
    getOptions({
      formatter: "string",
      // Inline config keeps the test independent of any config file on disk.
      config: { rules: { "color-no-invalid-hex": true } },
      cache: false,
    }),
    { emit: ({ formattedText }) => emitted.push(formattedText) },
    dir,
  );
  await linter.lintAll();
  return emitted;
};

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true })));
});

describe("createLinter with the installed Stylelint", () => {
  it("reports a rule violation through the formatter and the emit adapter", async () => {
    const dir = await makeProject({ "src/a.css": "a {\n  color: #zzz;\n}\n" });
    const emitted = await lintProject(dir);

    expect(emitted).toHaveLength(1);
    expect(emitted[0]).toContain("color-no-invalid-hex");
    expect(emitted[0]).toContain("a.css");
  });

  it("emits nothing when the style is valid", async () => {
    const dir = await makeProject({ "src/a.css": "a {\n  color: #fff;\n}\n" });

    expect(await lintProject(dir)).toEqual([]);
  });

  it("does not report or fix a file that exclude matches", async () => {
    // `#zzz` stays and is reported; `#FFFFFF` is fixable.
    const css = "a {\n  color: #zzz;\n  background: #FFFFFF;\n}\n";
    const dir = await makeProject({
      "src/a.css": css,
      "src/generated/g.css": css,
    });
    const emitted: string[] = [];
    const linter = createLinter(
      getOptions({
        exclude: ["src/generated/**"],
        config: {
          rules: {
            "color-hex-length": "short",
            "color-no-invalid-hex": true,
          },
        },
        cache: false,
        fix: true,
      }),
      { emit: ({ formattedText }) => emitted.push(formattedText) },
      dir,
    );

    await linter.lintAll();

    expect(emitted).toHaveLength(1);
    expect(emitted[0]).toContain("a.css");
    expect(emitted[0]).not.toContain("g.css");
    expect(await readFile(join(dir, "src/a.css"), "utf8")).toContain("#FFF;");
    expect(await readFile(join(dir, "src/generated/g.css"), "utf8")).toBe(css);
  });

  it("scans the files under the root when `cwd` is set", async () => {
    // Stylelint resolves `files` from `cwd`, which now differs from the root.
    const dir = await makeProject({
      "app/src/a.css": "a {\n  color: #zzz;\n}\n",
    });
    const emitted: string[] = [];
    const linter = createLinter(
      getOptions({
        config: { rules: { "color-no-invalid-hex": true } },
        cwd: dir,
        cache: false,
      }),
      { emit: ({ formattedText }) => emitted.push(formattedText) },
      join(dir, "app"),
    );

    await linter.lintAll();

    expect(emitted).toHaveLength(1);
    expect(emitted[0]).toContain("a.css");
  });

  it("reuses a full-project scan until a matching file changes", async () => {
    const dir = await makeProject({ "src/a.css": "a {\n  color: #zzz;\n}\n" });
    const emitted: string[] = [];
    const linter = createLinter(
      getOptions({
        config: { rules: { "color-no-invalid-hex": true } },
        cache: false,
        lintDirtyOnly: false,
      }),
      { emit: ({ formattedText }) => emitted.push(formattedText) },
      dir,
    );

    const id = normalizePath(join(dir, "src/a.css"));
    await linter.lintAll();
    await linter.lint(id);
    await linter.lint(id);
    expect(emitted).toEqual([expect.stringContaining("#zzz")]);

    await writeFile(id, "a {\n  color: #yyy;\n}\n");
    linter.invalidate(id);
    await linter.lint(id);
    expect(emitted).toEqual([
      expect.stringContaining("#zzz"),
      expect.stringContaining("#yyy"),
    ]);
  });

  it("reports an invalid rule option even when emitError is false", async () => {
    const dir = await makeProject({ "src/a.css": "a {\n  color: #fff;\n}\n" });
    const emitted: string[] = [];
    const linter = createLinter(
      getOptions({
        config: { rules: { "color-no-invalid-hex": "bogus" } },
        cache: false,
        emitError: false,
      }),
      { emit: ({ formattedText }) => emitted.push(formattedText) },
      dir,
    );

    await linter.lintAll();

    expect(emitted).toHaveLength(1);
    expect(emitted[0]).toMatch(INVALID_OPTION_ERROR);
  });

  it("loads a formatter path relative to the Vite root", async () => {
    const dir = await makeProject({
      "src/a.css": "a {\n  color: #zzz;\n}\n",
      "formatter.mjs":
        "export default (results) => 'custom:' + results.length;\n",
    });
    const emitted: string[] = [];
    const linter = createLinter(
      getOptions({
        formatter: "./formatter.mjs",
        config: { rules: { "color-no-invalid-hex": true } },
        cache: false,
      }),
      { emit: ({ formattedText }) => emitted.push(formattedText) },
      dir,
    );

    await linter.lintAll();

    expect(emitted).toEqual(["custom:1"]);
  });

  it("loads an absolute formatter path", async () => {
    const dir = await makeProject({
      "src/a.css": "a {\n  color: #zzz;\n}\n",
      "formatter.mjs":
        "export default (results) => 'absolute:' + results.length;\n",
    });
    const emitted: string[] = [];
    const linter = createLinter(
      getOptions({
        formatter: join(dir, "formatter.mjs"),
        config: { rules: { "color-no-invalid-hex": true } },
        cache: false,
      }),
      { emit: ({ formattedText }) => emitted.push(formattedText) },
      dir,
    );

    await linter.lintAll();

    expect(emitted).toEqual(["absolute:1"]);
  });

  it("fails with a clear error for an unknown formatter name", async () => {
    const dir = await makeProject({ "src/a.css": "a {\n  color: #fff;\n}\n" });
    const linter = createLinter(
      getOptions({ formatter: "does-not-exist", cache: false }),
      {},
      dir,
    );

    await expect(linter.lintAll()).rejects.toThrow(INVALID_FORMATTER_ERROR);
  });

  it("fails when a custom formatter file does not export a function", async () => {
    const dir = await makeProject({
      "src/a.css": "a {\n  color: #zzz;\n}\n",
      "formatter.mjs": "export const value = 1;\n",
    });
    const linter = createLinter(
      getOptions({
        formatter: "./formatter.mjs",
        config: { rules: { "color-no-invalid-hex": true } },
        cache: false,
      }),
      {},
      dir,
    );

    await expect(linter.lintAll()).rejects.toThrow(
      FORMATTER_NOT_FUNCTION_ERROR,
    );
  });

  it("loads stylelintPath relative to the root and gives Stylelint a no-op formatter", async () => {
    const dir = await makeProject({
      "custom-stylelint.mjs": `export default {
  formatters: {
    string: Promise.resolve((results, returnValue) => {
      if (
        results.length !== 1 ||
        returnValue.results !== results ||
        returnValue.errored !== true
      ) {
        return "unexpected";
      }
      return "formatted:1";
    }),
  },
  lint: async (options) => {
    if (
      typeof options.formatter !== "function" ||
      options.formatter([], {}) !== ""
    ) {
      throw new Error("Stylelint received a non-empty formatter");
    }
    return {
      cwd: options.cwd ?? "",
      results: [
        {
          source: "virtual.css",
          ignored: false,
          deprecations: [],
          invalidOptionWarnings: [],
          parseErrors: [],
          warnings: [
            {
              line: 1,
              column: 1,
              rule: "rule",
              text: "msg",
              severity: "error",
            },
          ],
        },
      ],
      errored: false,
      report: "unused",
    };
  },
};
`,
    });
    const emitted: string[] = [];
    // Tests intentionally exercise the module-loading boundary.
    const linter = createLinter(
      getOptions({
        stylelintPath: "./custom-stylelint.mjs",
        config: { rules: {} },
        cache: false,
      }),
      { emit: ({ formattedText }) => emitted.push(formattedText) },
      dir,
    );

    await linter.lintAll();

    expect(emitted).toEqual(["formatted:1"]);
  });
});
