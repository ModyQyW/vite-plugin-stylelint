import { isAbsolute, posix, resolve } from "node:path";
import picomatch from "picomatch";
import { normalizePath } from "vite";
import type {
  FilterPattern,
  ResolvedOptions,
  StylelintPluginUserOptions,
} from "./types";

const DEFAULT_INCLUDE = ["src/**/*.{css,scss,sass,less,styl,vue,svelte}"];
const DEFAULT_EXCLUDE = ["**/node_modules/**"];

export const normalizePatterns = (patterns: FilterPattern): string[] =>
  [patterns].flat().filter((pattern) => pattern.length > 0);

export const getOptions = ({
  test,
  dev,
  build,
  cache,
  include,
  exclude,
  stylelintPath,
  formatter,
  lintInWorker,
  lintOnStart,
  lintDirtyOnly,
  emitError,
  emitErrorAsWarning,
  emitWarning,
  emitWarningAsError,
  customOverlay,
  ...stylelintOptions
}: StylelintPluginUserOptions = {}): ResolvedOptions => ({
  plugin: {
    test: test ?? false,
    dev: dev ?? true,
    build: build ?? false,
    include: normalizePatterns(include ?? DEFAULT_INCLUDE),
    exclude: normalizePatterns(exclude ?? DEFAULT_EXCLUDE),
    stylelintPath: stylelintPath ?? "stylelint",
    formatter: formatter ?? "string",
    lintInWorker: lintInWorker ?? false,
    lintOnStart: lintOnStart ?? false,
    lintDirtyOnly: lintDirtyOnly ?? true,
    emitError: emitError ?? true,
    emitErrorAsWarning: emitErrorAsWarning ?? false,
    emitWarning: emitWarning ?? true,
    emitWarningAsError: emitWarningAsError ?? false,
    customOverlay: customOverlay ?? false,
  },
  stylelint: {
    cache: cache ?? true,
    ...stylelintOptions,
  },
});

// The characters that Vite's `createFilter` escapes in the root before it joins
// a pattern, so that the root path is not read as glob syntax.
const GLOB_SYNTAX = /[-^$*+?.()|[\]{}]/gu;

// The end anchor of a compiled pattern. It is not escaped.
const END_ANCHOR = /(?<!\\)\$$/u;

// Matches no id. An empty include pattern list must select nothing, while Vite's
// hook filter reads an empty include list as "no restriction".
const NEVER_MATCH = /(?!)/u;

/**
 * Build the same regular expressions that Vite's `createFilter` builds for
 * `include` and `exclude`, resolved against the Vite root.
 *
 * The linter filter and the `transform` hook filter use these expressions, so
 * both accept the same modules. A plain string pattern does not do this: Vite
 * resolves a plain string against `process.cwd()`, not against the root.
 *
 * A module id can have a query after the path (`a.css?inline`,
 * `App.vue?type=style`). Each expression accepts an optional query, so it
 * selects the file with or without a query.
 *
 * Empty patterns are dropped; an empty pattern list selects nothing.
 *
 * Keep this function in step with `getMatcherString` in Vite's `createFilter`.
 */
export const toRootFilterRegExps = (
  patterns: FilterPattern,
  root: string,
): RegExp[] => {
  const normalized = normalizePatterns(patterns);
  if (normalized.length === 0) {
    return [NEVER_MATCH];
  }
  const base = normalizePath(resolve(root)).replace(GLOB_SYNTAX, "\\$&");
  return normalized.map((pattern) => {
    const { source, flags } = picomatch.makeRe(
      isAbsolute(pattern) || pattern.startsWith("**")
        ? normalizePath(pattern)
        : posix.join(base, normalizePath(pattern)),
      { dot: true },
    );
    return new RegExp(
      source.replace(END_ANCHOR, String.raw`(?:\?.*)?$`),
      flags,
    );
  });
};
