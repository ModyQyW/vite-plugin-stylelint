import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { normalizePath } from "vite";
import { afterEach, describe, expect, it } from "vitest";
import { createLinter } from "./linter";
import { makeCountingStylelintSource } from "./test-fixtures";
import type { OverlayPayload } from "./types";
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

  it("batches concurrent lint calls into one lintFiles call", async () => {
    const files: Record<string, string> = {
      "custom-stylelint.mjs": makeCountingStylelintSource({
        lintLog: "calls.log",
      }),
    };
    for (let index = 0; index < 10; index += 1) {
      files[`src/file-${index}.css`] = "a {}\n";
    }
    const dir = await makeProject(files);
    const linter = createLinter(
      getOptions({
        stylelintPath: "./custom-stylelint.mjs",
        include: ["src/**/*.css"],
        cache: false,
      }),
      {},
      dir,
    );
    const ids = Array.from({ length: 10 }, (_, index) =>
      normalizePath(join(dir, `src/file-${index}.css`)),
    );

    await Promise.all(ids.map((id) => linter.lint(id)));

    const calls = (await readFile(join(dir, "calls.log"), "utf8"))
      .trim()
      .split("\n");
    expect(calls).toEqual(["10"]);
  });

  it("dedupes lintMany ids into one lintFiles call", async () => {
    const files: Record<string, string> = {
      "custom-stylelint.mjs": makeCountingStylelintSource({
        lintLog: "calls.log",
      }),
    };
    for (let index = 0; index < 10; index += 1) {
      files[`src/file-${index}.css`] = "a {}\n";
    }
    const dir = await makeProject(files);
    const linter = createLinter(
      getOptions({
        stylelintPath: "./custom-stylelint.mjs",
        include: ["src/**/*.css"],
        cache: false,
      }),
      {},
      dir,
    );
    const ids = Array.from({ length: 10 }, (_, index) =>
      normalizePath(join(dir, `src/file-${index}.css`)),
    );

    await linter.lintMany([...ids, ...ids]);

    const calls = (await readFile(join(dir, "calls.log"), "utf8"))
      .trim()
      .split("\n");
    expect(calls).toEqual(["10"]);
  });

  it("pushes one overlay payload for a batch of files", async () => {
    const dir = await makeProject({
      "src/a.css": "a { color: #zzz; }\n",
      "src/b.css": "b { color: #yyy; }\n",
    });
    const payloads: (OverlayPayload | undefined)[] = [];
    const linter = createLinter(
      getOptions({
        cache: false,
        config: { rules: { "color-no-invalid-hex": true } },
        include: ["src/**/*.css"],
      }),
      {
        emit: () => {
          // Output is covered by the dedicated emit tests.
        },
        onOverlayPayload: (payload) => payloads.push(payload),
      },
      dir,
    );

    await Promise.all([
      linter.lint(normalizePath(join(dir, "src/a.css"))),
      linter.lint(normalizePath(join(dir, "src/b.css"))),
    ]);

    expect(payloads).toHaveLength(1);
    expect(payloads[0]?.results).toHaveLength(2);
  });

  it("does not push overlay payloads for untracked removals", async () => {
    const dir = await makeProject({ "src/a.css": "a { color: #zzz; }\n" });
    const payloads: (OverlayPayload | undefined)[] = [];
    const linter = createLinter(
      getOptions({
        cache: false,
        config: { rules: { "color-no-invalid-hex": true } },
        include: ["src/**/*.css"],
      }),
      {
        emit: () => {
          // Output is covered by the dedicated emit tests.
        },
        onOverlayPayload: (payload) => payloads.push(payload),
      },
      dir,
    );
    const id = normalizePath(join(dir, "src/a.css"));

    await linter.lint(id);
    expect(payloads).toHaveLength(1);

    linter.remove(normalizePath(join(dir, "src/missing.css")));
    expect(payloads).toHaveLength(1);

    linter.remove(id);
    expect(payloads).toHaveLength(2);
    expect(payloads[1]).toBeUndefined();
  });

  it("skips a file already linted until it changes", async () => {
    const dir = await makeProject({ "src/a.css": "a { color: #zzz; }\n" });
    const emitted: string[] = [];
    const linter = createLinter(
      getOptions({
        config: { rules: { "color-no-invalid-hex": true } },
        cache: false,
      }),
      { emit: ({ formattedText }) => emitted.push(formattedText) },
      dir,
    );
    const id = normalizePath(join(dir, "src/a.css"));

    await linter.lint(id);
    await linter.lint(id);
    expect(emitted).toHaveLength(1);

    await writeFile(id, "a { color: #yyy; }\n");
    linter.invalidate(id);
    await linter.lint(id);
    expect(emitted).toHaveLength(2);
    expect(emitted[1]).toContain("#yyy");
  });

  it("caches post-fix results after a fixing full scan", async () => {
    const dir = await makeProject({
      "src/a.css": "a {\n  color: #zzz;\n  background: #FFFFFF;\n}\n",
    });
    const emitted: string[] = [];
    const linter = createLinter(
      getOptions({
        cache: false,
        fix: true,
        lintDirtyOnly: false,
        config: {
          rules: {
            "color-hex-length": "short",
            "color-no-invalid-hex": true,
          },
        },
      }),
      { emit: ({ formattedText }) => emitted.push(formattedText) },
      dir,
    );
    const id = normalizePath(join(dir, "src/a.css"));

    await linter.lintAll();
    expect(await readFile(id, "utf8")).toContain("#FFF;");
    expect(emitted).toHaveLength(1);
    expect(emitted[0]).toContain("color-no-invalid-hex");

    await linter.lint(id);
    expect(emitted).toHaveLength(1);
  });

  it("skips every kind of work for an empty include", async () => {
    const dir = await makeProject({
      "custom-stylelint.mjs": makeCountingStylelintSource({
        initLog: "init.log",
        lintLog: "calls.log",
      }),
      "src/a.css": "a {}\n",
    });
    const linter = createLinter(
      getOptions({
        cache: false,
        include: [],
        stylelintPath: "./custom-stylelint.mjs",
      }),
      {},
      dir,
    );
    const id = normalizePath(join(dir, "src/a.css"));

    await linter.lintAll();
    await linter.lint(id);
    await linter.lintMany([id]);

    expect(existsSync(join(dir, "init.log"))).toBe(false);
    expect(existsSync(join(dir, "calls.log"))).toBe(false);
  });

  it("retries lintAll after a failure when lintDirtyOnly is false", async () => {
    const dir = await makeProject({
      "src/a.css": "a { color: #fff; }\n",
      "retry-stylelint.mjs": `let calls = 0;
export default {
  formatters: { string: Promise.resolve(() => "") },
  lint: async (options) => {
    calls += 1;
    if (calls === 1) {
      throw new Error("transient lint failure");
    }
    return {
      cwd: options.cwd ?? "",
      results: [
        {
          source: ${JSON.stringify("")},
          ignored: false,
          deprecations: [],
          invalidOptionWarnings: [],
          parseErrors: [],
          warnings: [],
        },
      ],
      errored: false,
      report: "",
    };
  },
};
`,
    });
    const linter = createLinter(
      getOptions({
        cache: false,
        lintDirtyOnly: false,
        stylelintPath: "./retry-stylelint.mjs",
      }),
      {},
      dir,
    );

    await expect(linter.lintAll()).rejects.toThrow("transient lint failure");
    await expect(
      linter.lint(normalizePath(join(dir, "src/a.css"))),
    ).resolves.toBeUndefined();
  });

  it("does not report or fix a **-excluded file outside root when cwd is set", async () => {
    const badCss = "a {\n  color: #zzz;\n  background: #FFFFFF;\n}\n";
    const dir = await makeProject({
      "app/src/a.css": "a {\n  color: #fff;\n}\n",
      "shared/generated/bad.css": badCss,
    });
    const emitted: string[] = [];
    const linter = createLinter(
      getOptions({
        cache: false,
        config: {
          rules: {
            "color-hex-length": "short",
            "color-no-invalid-hex": true,
          },
        },
        cwd: dir,
        exclude: ["**/generated/**"],
        fix: true,
        include: ["src/**/*.css", "../shared/**/*.css"],
      }),
      { emit: ({ formattedText }) => emitted.push(formattedText) },
      join(dir, "app"),
    );

    await linter.lintAll();

    expect(emitted).toEqual([]);
    expect(await readFile(join(dir, "shared/generated/bad.css"), "utf8")).toBe(
      badCss,
    );
  });

  it("discards stale results when a file is invalidated during an in-flight lint", async () => {
    const dir = await makeProject({
      "slow-stylelint.mjs": [
        'import { readFileSync } from "node:fs";',
        "let calls = 0;",
        "export default {",
        '  formatters: { string: Promise.resolve((results) => results.flatMap((r) => r.warnings.map((w) => w.text)).join("\\n")) },',
        "  lint: async (options) => {",
        "    calls += 1;",
        "    const call = calls;",
        "    const filePath = Array.isArray(options.files) ? options.files[0] : options.files;",
        '    const content = readFileSync(filePath, "utf8");',
        "    if (call === 1) {",
        "      await new Promise((resolve) => setTimeout(resolve, 60));",
        "    }",
        "    return {",
        '      cwd: options.cwd ?? "",',
        "      results: [{",
        "        source: filePath,",
        "        ignored: false,",
        "        deprecations: [],",
        "        invalidOptionWarnings: [],",
        "        parseErrors: [],",
        '        warnings: content.includes("bad")',
        '          ? [{ line: 1, column: 1, severity: "error", rule: "test/stale", text: "bad-" + call }]',
        "          : [],",
        "      }],",
        '      errored: content.includes("bad"),',
        '      report: "",',
        "    };",
        "  },",
        "};",
      ].join("\n"),
      "src/a.css": "a { color: bad; }\n",
    });
    const emitted: string[] = [];
    const payloads: (OverlayPayload | undefined)[] = [];
    const linter = createLinter(
      getOptions({
        cache: false,
        include: ["src/**/*.css"],
        stylelintPath: "./slow-stylelint.mjs",
      }),
      {
        emit: ({ formattedText }) => emitted.push(formattedText),
        onOverlayPayload: (payload) => payloads.push(payload),
      },
      dir,
    );
    const id = normalizePath(join(dir, "src/a.css"));

    const firstLint = linter.lint(id);
    await new Promise((resolve) => setTimeout(resolve, 25));
    await writeFile(id, "a { color: bad2; }\n");
    linter.invalidate(id);
    await firstLint;

    expect(emitted).toEqual([]);
    expect(payloads).toEqual([]);

    await linter.lint(id);
    expect(emitted).toEqual(["bad-2"]);
    expect(payloads).toHaveLength(1);
    expect(payloads[0]?.results[0]?.messages[0]?.message).toBe("bad-2");
  });

  it("discards stale results when a file is invalidated during an in-flight lintAll", async () => {
    const dir = await makeProject({
      "slow-stylelint.mjs": [
        'import { readFileSync } from "node:fs";',
        'import { fileURLToPath } from "node:url";',
        "let calls = 0;",
        "export default {",
        '  formatters: { string: Promise.resolve((results) => results.flatMap((r) => r.warnings.map((w) => w.text)).join("\\n")) },',
        "  lint: async (options) => {",
        "    calls += 1;",
        "    const call = calls;",
        '    const fileUrl = new URL("./src/a.css", import.meta.url);',
        '    const content = readFileSync(fileUrl, "utf8");',
        "    if (call === 1) {",
        "      await new Promise((resolve) => setTimeout(resolve, 60));",
        "    }",
        "    const absPath = fileURLToPath(fileUrl);",
        "    return {",
        '      cwd: options.cwd ?? "",',
        "      results: [{",
        "        source: absPath,",
        "        ignored: false,",
        "        deprecations: [],",
        "        invalidOptionWarnings: [],",
        "        parseErrors: [],",
        '        warnings: content.includes("bad")',
        '          ? [{ line: 1, column: 1, severity: "error", rule: "test/stale", text: "scan-" + call }]',
        "          : [],",
        "      }],",
        '      errored: content.includes("bad"),',
        '      report: "",',
        "    };",
        "  },",
        "};",
      ].join("\n"),
      "src/a.css": "a { color: bad; }\n",
    });
    const emitted: string[] = [];
    const payloads: (OverlayPayload | undefined)[] = [];
    const linter = createLinter(
      getOptions({
        cache: false,
        include: ["src/**/*.css"],
        lintDirtyOnly: false,
        stylelintPath: "./slow-stylelint.mjs",
      }),
      {
        emit: ({ formattedText }) => emitted.push(formattedText),
        onOverlayPayload: (payload) => payloads.push(payload),
      },
      dir,
    );
    const id = normalizePath(join(dir, "src/a.css"));

    const firstScan = linter.lintAll();
    await new Promise((resolve) => setTimeout(resolve, 25));
    await writeFile(id, "a { color: bad2; }\n");
    linter.invalidate(id);
    await firstScan;

    expect(emitted).toEqual([]);
    expect(payloads).toEqual([]);

    await linter.lint(id);
    expect(emitted).toEqual(["scan-2"]);
  });

  it("clears the cached full scan on remove after deleting a failing file", async () => {
    const dir = await makeProject({
      "src/bad.css": "a { color: #zzz; }\n",
      "src/good.css": "a { color: #fff; }\n",
    });
    const linter = createLinter(
      getOptions({
        cache: false,
        config: { rules: { "color-no-invalid-hex": true } },
        include: ["src/**/*.css"],
        lintDirtyOnly: false,
      }),
      {
        emit: ({ formattedText, textType }) => {
          if (textType === "error") {
            throw new Error(formattedText);
          }
        },
      },
      dir,
    );
    const badId = normalizePath(join(dir, "src/bad.css"));
    const goodId = normalizePath(join(dir, "src/good.css"));

    await expect(linter.lint(goodId)).rejects.toThrow("color-no-invalid-hex");

    await rm(badId);
    linter.remove(badId);
    await expect(linter.lint(goodId)).resolves.toBeUndefined();
  });
});
