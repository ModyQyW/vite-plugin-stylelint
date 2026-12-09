import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { normalizePath } from "@rollup/pluginutils";
import { afterEach, describe, expect, it } from "vitest";
import { createLinter } from "./linter";
import { getOptions } from "./utils";

// Runs against the real Stylelint installed in this workspace, so a breaking
// change in the Node API surface (option names, formatter lookup, result shape)
// fails here instead of in a user's build.
const dirs: string[] = [];

const makeProject = async (css: string) => {
  const dir = await mkdtemp(join(tmpdir(), "vite-plugin-stylelint-"));
  dirs.push(dir);
  await writeFile(join(dir, "a.css"), css);
  return dir;
};

const lintProject = async (dir: string) => {
  const emitted: string[] = [];
  const linter = createLinter(
    getOptions({
      // Stylelint globs need forward slashes; `join` produces backslashes on
      // Windows, which the globber reads as escapes and matches nothing.
      include: [normalizePath(join(dir, "**/*.css"))],
      formatter: "string",
      // Inline config keeps the test independent of any config file on disk.
      config: { rules: { "color-no-invalid-hex": true } },
      cwd: dir,
      cache: false,
    }),
    { emit: ({ formattedText }) => emitted.push(formattedText) },
  );
  await linter.lintAll();
  return emitted;
};

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true })));
});

describe("createLinter with the installed Stylelint", () => {
  it("reports a rule violation through the formatter and the emit adapter", async () => {
    const dir = await makeProject("a {\n  color: #zzz;\n}\n");
    const emitted = await lintProject(dir);

    expect(emitted).toHaveLength(1);
    expect(emitted[0]).toContain("color-no-invalid-hex");
    expect(emitted[0]).toContain("a.css");
  });

  it("emits nothing when the style is valid", async () => {
    const dir = await makeProject("a {\n  color: #fff;\n}\n");

    expect(await lintProject(dir)).toEqual([]);
  });

  it("does not report or fix a file that exclude matches", async () => {
    // `#zzz` stays and is reported; `#FFFFFF` is fixable.
    const css = "a {\n  color: #zzz;\n  background: #FFFFFF;\n}\n";
    const dir = await makeProject(css);
    const excluded = join(dir, "generated", "g.css");
    await mkdir(join(dir, "generated"));
    await writeFile(excluded, css);
    const emitted: string[] = [];
    const linter = createLinter(
      getOptions({
        include: [normalizePath(join(dir, "**/*.css"))],
        exclude: [normalizePath(join(dir, "generated/**"))],
        config: {
          rules: {
            "color-hex-length": "short",
            "color-no-invalid-hex": true,
          },
        },
        cwd: dir,
        cache: false,
        fix: true,
      }),
      { emit: ({ formattedText }) => emitted.push(formattedText) },
    );

    await linter.lintAll();

    expect(emitted).toHaveLength(1);
    expect(emitted[0]).toContain("a.css");
    expect(emitted[0]).not.toContain("g.css");
    expect(await readFile(join(dir, "a.css"), "utf8")).toContain("#FFF;");
    expect(await readFile(excluded, "utf8")).toBe(css);
  });

  it("reuses a full-project scan until a matching file changes", async () => {
    const dir = await makeProject("a {\n  color: #zzz;\n}\n");
    const emitted: string[] = [];
    const linter = createLinter(
      getOptions({
        include: [normalizePath(join(dir, "**/*.css"))],
        config: { rules: { "color-no-invalid-hex": true } },
        cwd: dir,
        cache: false,
        lintDirtyOnly: false,
      }),
      { emit: ({ formattedText }) => emitted.push(formattedText) },
    );

    const id = normalizePath(join(dir, "a.css"));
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
});
