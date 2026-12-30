---
description: "Every option the plugin accepts: shared Stylelint options such as fix and cache, plus plugin options for file matching, workers, the overlay, and error reporting."
---

# Options

The plugin takes Stylelint [shared options](https://stylelint.io/user-guide/options) and its own extra options in one object. The plugin always overrides the `files` option.

Each option lists the release that added it and each later release that changed its default or its meaning.

## Shared Options

The sections below cover the most common ones. The link above covers the rest.

### `fix`

- Type: `boolean`
- Default: `false`
- Since: v1.0.0

Whether Stylelint rewrites the problems it can fix.

### `cache`

- Type: `boolean`
- Stylelint default: `false`
- Plugin default: `true`
- Since: v1.0.0

Whether to enable the cache. Stylelint disables it by default. The plugin enables it for speed.

### `cacheLocation`

- Type: `string`
- Default: `.stylelintcache`
- Since: v1.2.0
- Changed: v4.0.0 — the default became `.stylelintcache`. Earlier releases kept the cache in Vite's cache directory.

The path to the cache file.

## Extra Options

### `test`

- Type: `boolean`
- Default: `false`
- Since: v5.0.1

Whether to run Stylelint when Vite runs under Vitest (`process.env.VITEST`). A plain `vite --mode test` run does not apply. See [Configuring Vitest](https://vitest.dev/guide/#configuring-vitest).

### `dev`

- Type: `boolean`
- Default: `true`
- Since: v3.2.0

Whether to run Stylelint under `serve`. See [Command Line Interface](https://vite.dev/guide/#command-line-interface).

### `build`

- Type: `boolean`
- Default: `false`
- Since: v3.2.0
- Changed: v4.0.0 — the default became `false`.

Whether to run Stylelint under `build`. See [Command Line Interface](https://vite.dev/guide/#command-line-interface).

### `include`

- Type: `string | string[]`
- Default: `["src/**/*.{css,scss,sass,less,styl,vue,svelte}"]`
- Since: v1.0.0
- Changed: v1.1.1 — the default became a regular expression that also matched files outside `src`.
- Changed: v2.2.0 — `.svelte` files join the default.
- Changed: v3.0.0 — accepts strings only. The default became the `src` globs.
- Changed: v7.0.0 — relative patterns resolve against the Vite root, and the filter accepts a query suffix.
- Changed: v7.0.1 — empty strings are ignored, and an empty list lints nothing.

The files to lint. Most projects never change it. Change it only when the `include` and `exclude` ranges overlap.

Relative patterns resolve against the Vite `root`, which defaults to `process.cwd()`. Stylelint resolves the patterns of a full-project scan from its `cwd` option, which the plugin defaults to the Vite `root`.

- The plugin selects modules with [Vite's `createFilter`](https://vite.dev/guide/api-plugin#filtering-include-exclude-pattern), built from `include` and `exclude`. The value must be a valid [Picomatch 4](https://github.com/micromatch/picomatch) pattern.
- Vite normalizes a module id to forward slashes before it tests the id ([path normalization](https://vite.dev/guide/api-plugin#path-normalization)). Write the patterns with forward slashes, also on Windows.
- A full-project scan (`lintOnStart` on, or `lintDirtyOnly` off) passes the value to [stylelint.lint](https://stylelint.io/user-guide/node-api/) as `files`. The value must also be a glob that Stylelint understands. Stylelint 18 resolves globs with [tinyglobby](https://github.com/SuperchupuDev/tinyglobby).

The filter accepts a module id with a query after the path. So `src/**/*.css` also selects `src/a.css?inline`, and `src/**/*.vue` also selects `src/App.vue?type=style`.

Do not start a pattern with `!`. The filter does not support a negated pattern. Put the file in `exclude` instead.

Empty strings are ignored. If no pattern remains, the plugin lints nothing, even with `lintOnStart` on or `lintDirtyOnly` off.

### `exclude`

- Type: `string | string[]`
- Default: `['**/node_modules/**']`
- Since: v1.0.0
- Changed: v3.0.0 — accepts strings only. The default includes `virtual:`.
- Changed: v7.0.0 — relative patterns resolve against the Vite root.
- Changed: v7.0.1 — the default became `['**/node_modules/**']`, which excludes nested `node_modules` directories.

The files not to lint. Most projects never change it. Change it only when the `include` and `exclude` ranges overlap.

The plugin always ignores the virtual module. You do not configure that here.

Relative patterns resolve against the Vite `root`, which defaults to `process.cwd()`. The value must be a valid [Picomatch 4](https://github.com/micromatch/picomatch) pattern.

Patterns match the complete path. To exclude a directory, write `dist/**`; a bare directory name such as `dist` matches only that path.

A full-project scan (`lintOnStart` on, or `lintDirtyOnly` off) passes each pattern to Stylelint as a negated glob (`!pattern`). So the value must also be a glob that Stylelint understands. In every mode, a file that this value matches is neither reported nor fixed.

### `stylelintPath`

- Type: `string`
- Default: `"stylelint"`
- Since: v2.0.0

The path to the Stylelint used for linting. The plugin loads it with a [dynamic import](https://javascript.info/modules-dynamic-imports). A relative path resolves against the Vite `root`. Read [Vite server.fs options](https://vite.dev/config/server-options#server-fs-strict) first.

### `formatter`

- Type: `string | function`
- Default: `"string"`
- Since: v1.0.0

The formatter name, path or function. The plugin formats the filtered results itself, using the same names, paths and signatures as [Stylelint's formatter option](https://stylelint.io/user-guide/options/#formatter). A relative path resolves against the Vite `root`. A formatter file must export a function as its default export.

### `lintInWorker`

- Type: `boolean`
- Default: `false`
- Since: v4.3.0

Lint in a [worker](https://nodejs.org/api/worker_threads.html).

A worker keeps Vite fast. The trade-off: the build no longer stops on Stylelint errors, and Vite's native overlay is gone. The terminal still prints the errors. The custom overlay still works with `lintInWorker`.

The plugin clones the options into the worker. An option that cannot be cloned, such as a formatter function or a `customSyntax` object with functions, fails with an error. Use a formatter name or path string, or turn `lintInWorker` off.

The build waits for the worker to finish its lint jobs before it stops the worker. The wait is limited to 120 s in build and 10 s under `serve`. After that, the plugin stops the worker and warns that results can be missing.

Concurrent transform ids are batched in a short window and linted in one Stylelint call. In watch mode the worker stays alive across rebuilds, resets its scan caches at each `buildStart`, and stops when the watcher closes. A normal build stops the worker when the build ends.

[vite-plugin-checker](https://github.com/fi3ework/vite-plugin-checker) solves the same problem. Pick whichever fits your setup.

### `customOverlay`

- Type: `boolean | CustomOverlayOptions`
- Default: `false`
- Since: v6.3.0

```ts
interface CustomOverlayOptions {
  initialIsOpen?: boolean | "error";
  position?: "tl" | "tr" | "bl" | "br";
  theme?: Partial<Record<ThemeKey, string>>;
  zIndex?: number;
}
```

Use the plugin's custom overlay instead of Vite's native error overlay.

The native overlay renders Stylelint's ANSI-colored `string` output verbatim. Color is lost in the browser, or the escape codes show through. The custom overlay renders structured results natively. It also works when `lintInWorker` is on, which the native overlay does not.

In an environment without a DOM entry (mini-programs, SSR, headless tests), the runtime does not load, and no overlay appears. If the server returns an HTML entry and the runtime does not ping within the grace window, the plugin warns once. It then prints to the terminal only.

The panel follows the current results. A file that no longer reports a problem leaves the panel. A deleted file also leaves the panel. The panel keeps its scroll position when results update.

The runtime uses Vite's WebSocket. When `server.hmr` or `server.ws` is disabled, the plugin warns once and falls back to Vite's native overlay or terminal output.

- `false`: keep Vite's native overlay. With `lintInWorker` there is no overlay at all.
- `true`: use the custom overlay with default styling.
- `{...}`: use the custom overlay with the given styling.

This option applies under `serve` only. In `build` mode the native `context.error` blocking behavior is always preserved.

#### `customOverlay.position`

- Type: `"tl" | "tr" | "bl" | "br"`
- Default: `"br"`
- Since: v6.3.0

Set the viewport corner for the badge and panel.

#### `customOverlay.initialIsOpen`

- Type: `boolean | "error"`
- Default: `"error"`
- Since: v6.3.0

Control whether the panel starts open. Use `"error"` to open the panel only when at least one error exists.

#### `customOverlay.zIndex`

- Type: `number`
- Default: `99998`
- Since: v6.3.0

Set the CSS `z-index` of the overlay so it renders above high-layer UI elements.

#### `customOverlay.theme`

- Type: `Partial<Record<ThemeKey, string>>`
- Since: v6.3.0

Override the predefined CSS variables of the overlay. Use these keys:

- `--vite-plugin-stylelint-bg`
- `--vite-plugin-stylelint-panel-bg`
- `--vite-plugin-stylelint-error`
- `--vite-plugin-stylelint-warning`
- `--vite-plugin-stylelint-text`
- `--vite-plugin-stylelint-font-mono`
- `--vite-plugin-stylelint-radius`

### `lintOnStart`

- Type: `boolean`
- Default: `false`
- Since: v3.0.0

Lint the files matched by `include` once, in the `buildStart` hook.

The scan results are reused by later transforms until a file changes, so each problem is reported once. With `fix: true`, the cache holds the post-fix results. Each watch rebuild resets the scan and runs `lintOnStart` again.

Under `serve`, a lint error is logged and the server still starts. Under `build`, a lint error fails the build.

Without a cache, and without `lintInWorker`, this makes Vite's first start noticeably slower.

### `lintDirtyOnly`

- Type: `boolean`
- Default: `true`
- Since: v5.0.0

Outside the `buildStart` hook, lint only the files a request touches. The files matched by `exclude` are skipped.

When this option is off, the plugin lints the whole project once per build: the files that `include` matches, minus the files that `exclude` matches. In dev, after a matching file changes, the next matching transform scans the project again.

Concurrent transforms are batched into one Stylelint call. With `lintOnStart` on, the full-scan results are reused until a file changes.

### `emitError`

- Type: `boolean`
- Default: `true`
- Since: v2.0.0

Emit found errors.

### `emitErrorAsWarning`

- Type: `boolean`
- Default: `false`
- Since: v2.1.0

Emit found errors as warnings. Useful while prototyping. This flips the output channel only; the formatter still prints the original severity. When `emitWarningAsError` is on too, a promoted warning still counts as an error for the output channel.

### `emitWarning`

- Type: `boolean`
- Default: `true`
- Since: v2.0.0

Emit found warnings.

### `emitWarningAsError`

- Type: `boolean`
- Default: `false`
- Since: v2.1.0

Emit found warnings as errors. This flips the output channel only; the formatter still prints the original severity. When `emitErrorAsWarning` is on too, an error that was not flipped still counts as an error for the output channel.
