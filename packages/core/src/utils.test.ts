import { resolve } from "node:path";
import { createFilter, normalizePath } from "vite";
import { describe, expect, it } from "vitest";
import { getOptions, toRootFilterRegExps } from "./utils";

// `resolve` adds the drive letter on Windows, so build the ids from the
// resolved root instead of hardcoding a POSIX path.
const root = normalizePath(resolve("/repo/apps/web"));
const parent = normalizePath(resolve(root, "../shared"));

// The hook filter must accept exactly the ids that the linter filter accepts.
const ids = [
  `${root}/src/a.css`,
  `${root}/src/nested/b.css`,
  `${root}/node_modules/x/src/a.css`,
  `${parent}/a.css`,
  `${root}/mysrc/a.css`,
  `${root}/node_modules`,
  "/other/src/a.css",
];

const hookFilter = (patterns: string | string[]) => {
  const regexps = toRootFilterRegExps(patterns, root);
  return (id: string) => regexps.some((regexp) => regexp.test(id));
};

const matchesAny = (patterns: string | string[], id: string) =>
  toRootFilterRegExps(patterns, root).some((regexp) => regexp.test(id));

describe("getOptions", () => {
  it("keeps plugin options out of the Stylelint options", () => {
    const { plugin, stylelint } = getOptions({
      cache: false,
      fix: true,
      include: "src/**/*.css",
      lintInWorker: true,
    });

    expect(plugin.include).toEqual(["src/**/*.css"]);
    expect(plugin.lintInWorker).toBe(true);
    expect(stylelint).toEqual({ cache: false, fix: true });
    expect("cache" in plugin).toBe(false);
  });

  it("excludes nested node_modules with the default exclude", () => {
    const { plugin } = getOptions({});

    expect(plugin.exclude).toEqual(["**/node_modules/**"]);
    const linterFilter = createFilter("**/*.css", plugin.exclude, {
      resolve: root,
    });
    expect(linterFilter(`${root}/node_modules/pkg/a.css`)).toBe(false);
    expect(matchesAny(plugin.exclude, `${root}/node_modules/pkg/a.css`)).toBe(
      true,
    );
  });

  it("drops empty include patterns", () => {
    const { plugin } = getOptions({ include: ["", "src/**/*.css", ""] });

    expect(plugin.include).toEqual(["src/**/*.css"]);
  });
});

describe("toRootFilterRegExps", () => {
  it.each([
    ["src/**/*.css"],
    ["./src/**/*.css"],
    ["../shared/**/*.css"],
    ["**/src/*.css"],
    [`${parent}/*.css`],
    ["node_modules"],
    ["virtual:"],
    ["../"],
    [""],
  ])("selects the same ids as createFilter for %j", (pattern) => {
    const linterFilter = createFilter(pattern, null, { resolve: root });
    const accepted = ids.filter((id) => linterFilter(id));
    expect(ids.filter(hookFilter(pattern))).toEqual(accepted);
    // A query does not change the decision: Vite adds one to many style ids.
    const withQuery = (id: string) => `${id}?inline`;
    expect(ids.map(withQuery).filter(hookFilter(pattern))).toEqual(
      accepted.map(withQuery),
    );
  });

  it.each([
    [`${root}/src/a.css?inline`],
    [`${root}/src/App.vue?type=style`],
    [`${root}/src/App.vue?vue&type=style&index=0&lang.css`],
    [`${root}/src/Comp.svelte?svelte&type=style&lang.css`],
  ])("selects the style module %s with the default include", (id) => {
    expect(
      hookFilter("src/**/*.{css,scss,sass,less,styl,vue,svelte}")(id),
    ).toBe(true);
  });

  it("matches the path before the query, not the query itself", () => {
    expect(hookFilter("node_modules")(`${root}/node_modules?inline`)).toBe(
      true,
    );
    expect(hookFilter("src/**/*.css")(`${root}/src/a.css.map?inline`)).toBe(
      false,
    );
  });

  it("does not select a dependency file for a source pattern", () => {
    expect(hookFilter("src/**/*.css")(`${root}/node_modules/x/src/a.css`)).toBe(
      false,
    );
  });

  it("matches nothing for an empty pattern list", () => {
    expect(matchesAny([], `${root}/src/a.css`)).toBe(false);
    expect(matchesAny("", `${root}/src/a.css`)).toBe(false);
  });

  it("rejects null-byte ids", () => {
    expect(hookFilter("src/**/*.css")(`\0${root}/src/a.css`)).toBe(false);
  });

  it("escapes glob syntax in the root", () => {
    // `resolve` adds the drive letter on Windows.
    const base = normalizePath(resolve("/repo"));
    const [regexp] = toRootFilterRegExps("src/*.css", `${base}/(app)`);
    expect(regexp?.test(`${base}/(app)/src/a.css`)).toBe(true);
    expect(regexp?.test(`${base}/app/src/a.css`)).toBe(false);
  });
});
