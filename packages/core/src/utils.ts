import { isAbsolute, posix, resolve } from "node:path";
import { normalizePath } from "@rollup/pluginutils";
import picomatch from "picomatch";
import type {
  FilterPattern,
  StylelintPluginOptions,
  StylelintPluginUserOptions,
} from "./types";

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
}: StylelintPluginUserOptions): StylelintPluginOptions => ({
  test: test ?? false,
  dev: dev ?? true,
  build: build ?? false,
  cache: cache ?? true,
  include: include ?? ["src/**/*.{css,scss,sass,less,styl,vue,svelte}"],
  exclude: exclude ?? ["node_modules", "virtual:"],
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
  ...stylelintOptions,
});

// The characters that `createFilter` escapes in the root before it joins a
// pattern, so that the root path is not read as glob syntax.
const GLOB_SYNTAX = /[-^$*+?.()|[\]{}]/gu;

/**
 * Compile `include`/`exclude` into the regular expressions of the `transform`
 * hook filter, resolved against the Vite root.
 *
 * Vite resolves a plain string pattern against `process.cwd()`, but the linter
 * filter resolves it against the Vite root. On a project whose root differs from
 * the working directory, the two disagree and the hook skips files the linter
 * would accept. A regular expression carries the base itself, so the hook filter
 * accepts exactly the modules that the linter filter accepts.
 *
 * Keep this function in step with `getMatcherString` in `createFilter`.
 */
export const toRootFilterRegExps = (patterns: FilterPattern, root: string) => {
  const base = normalizePath(resolve(root)).replace(GLOB_SYNTAX, "\\$&");
  return [patterns]
    .flat()
    .map((pattern) =>
      picomatch.makeRe(
        isAbsolute(pattern) || pattern.startsWith("**")
          ? normalizePath(pattern)
          : posix.join(base, normalizePath(pattern)),
        { dot: true },
      ),
    );
};
