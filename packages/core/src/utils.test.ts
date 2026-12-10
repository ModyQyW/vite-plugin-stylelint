import { resolve } from "node:path";
import { createFilter, normalizePath } from "@rollup/pluginutils";
import { describe, expect, it } from "vitest";
import { toRootFilterRegExps } from "./utils";

const root = "/repo/apps/web";

// The hook filter must accept exactly the ids that the linter filter accepts.
const ids = [
  "/repo/apps/web/src/a.css",
  "/repo/apps/web/src/nested/b.css",
  "/repo/apps/web/node_modules/x/src/a.css",
  "/repo/apps/shared/a.css",
  "/repo/apps/web/mysrc/a.css",
  "/repo/apps/web/node_modules",
  "/other/src/a.css",
];

const hookFilter = (patterns: string | string[]) => {
  const regexps = toRootFilterRegExps(patterns, root);
  return (id: string) => regexps.some((regexp) => regexp.test(id));
};

describe("toRootFilterRegExps", () => {
  it.each([
    ["src/**/*.css"],
    ["./src/**/*.css"],
    ["../shared/**/*.css"],
    ["**/src/*.css"],
    ["/repo/apps/shared/*.css"],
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
    ["/repo/apps/web/src/a.css?inline"],
    ["/repo/apps/web/src/App.vue?type=style"],
    ["/repo/apps/web/src/App.vue?vue&type=style&index=0&lang.css"],
    ["/repo/apps/web/src/Comp.svelte?svelte&type=style&lang.css"],
  ])("selects the style module %s with the default include", (id) => {
    expect(
      hookFilter("src/**/*.{css,scss,sass,less,styl,vue,svelte}")(id),
    ).toBe(true);
  });

  it("matches the path before the query, not the query itself", () => {
    expect(
      hookFilter("node_modules")("/repo/apps/web/node_modules?inline"),
    ).toBe(true);
    expect(
      hookFilter("src/**/*.css")("/repo/apps/web/src/a.css.map?inline"),
    ).toBe(false);
  });

  it("does not select a dependency file for a source pattern", () => {
    expect(
      hookFilter("src/**/*.css")("/repo/apps/web/node_modules/x/src/a.css"),
    ).toBe(false);
  });

  it("escapes glob syntax in the root", () => {
    // `resolve` adds the drive letter on Windows.
    const base = normalizePath(resolve("/repo"));
    const [regexp] = toRootFilterRegExps("src/*.css", `${base}/(app)`);
    expect(regexp?.test(`${base}/(app)/src/a.css`)).toBe(true);
    expect(regexp?.test(`${base}/app/src/a.css`)).toBe(false);
  });
});
