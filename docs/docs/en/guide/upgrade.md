---
description: "How to upgrade vite-plugin-stylelint across major releases, including the ESM-only 7.0 release."
---

# Upgrade

## To 7.0

7.0 is a major release. It removes the CommonJS build, requires Vite 8 and Stylelint 18, and resolves `include` and `exclude` against the Vite root.

### 1. Check the requirements

| Tool      | Version                   |
| --------- | ------------------------- |
| Node      | `^20.19.0 \|\| >=22.12.0` |
| Vite      | `^8.0.0`                  |
| Stylelint | `^18.0.0`                 |

Stylelint 18 needs Node `^22.22.2 || ^24.15.0 || >=26`, which is higher than the plugin's own range. Use the higher of the two. Upgrade in this order: Node, Vite, Stylelint, then the plugin. [Version Compatibility](./compatibility) has the full table.

```sh
npm install vite-plugin-stylelint@^7 -D
```

### 2. Remove `@types/stylelint`

Stylelint 18 ships its own types. An installed `@types/stylelint` shadows them.

```sh
npm uninstall @types/stylelint
```

### 3. Replace `require` with `import`

The package no longer has a CommonJS entry.

- `vite.config.ts` and `vite.config.mjs` need no change.
- A CommonJS config (`vite.config.cjs`) must become `vite.config.mjs`, or the project must set `"type": "module"`.
- A tool that loads the plugin with `require("vite-plugin-stylelint")` fails with `ERR_REQUIRE_ESM`. Switch that tool to `import`.

### 4. Check `include` and `exclude`

Both options resolve against the Vite root now. Earlier releases resolved relative patterns against `process.cwd()`.

If a script starts Vite from another directory, a pattern such as `src/**/*.css` matches the files next to `vite.config.ts`, not the files next to the working directory. Keep the pattern if that is what you want. Otherwise pass an absolute pattern.

Full-project scans pass the root-resolved patterns to `stylelint.lint`, so they must also work with your Stylelint configuration.

### Defaults

No default changed between 6.x and 7.0.0. 7.0.1 changed the default `exclude` to `['**/node_modules/**']`, which excludes nested `node_modules` directories; virtual modules are still always ignored.

## To 6.0

### Remove `chokidar`

6.0.0 removed the `chokidar` option. In 5.x, `chokidar: true` started a second watcher for the `include` patterns; 6.x lints through Vite's own hooks only.

Delete the option. 6.x lints only the modules Vite processes, so a file that `@import` pulls in is no longer linted when it changes on its own. Set `lintOnStart: true` to scan the whole project at startup, and run Stylelint in a separate process or in CI for the rest.

### Check Node

6.0.0 requires Node `>=18`. 5.x accepted `>=14.18`.

## To 5.0

5.0.0 added the `lintDirtyOnly` option (default `true`). 5.0.1 added the `test` option (default `false`).

## To 4.0

4.0.0 changed the build output. `main` points at `dist/index.cjs`, and `module` points at `dist/index.js`. It requires Node `>=14.18`.

Two defaults changed:

- `build` is `false`. In 3.x it was `true`, so set `build: true` to keep linting during a build.
- `cacheLocation` is `.stylelintcache`. In 3.x it was a path inside Vite's cache directory.

## To 3.0

### Patterns use strings only

3.0.0 accepts strings in `include` and `exclude`. Regular expressions no longer work. Replace each regular expression with a glob. The default `include` became the `src` globs, and the default `exclude` became `['node_modules', 'virtual:']`, so virtual modules are now ignored by default.

### Replace `throwOnError` and `throwOnWarning`

3.0.0 removed the deprecated aliases. Use `emitError` and `emitWarning`.

### Scan on start

3.0.0 added `lintOnStart` (default `false`). It lints the files matched by `include` once, in the `buildStart` hook.

## To 2.0

2.0.0 is backward compatible with 1.x.

- `throwOnError` and `throwOnWarning` are deprecated. `emitError` and `emitWarning` replace them and default to `true`. The old names still work in 2.x.
- `stylelintPath` lets the plugin load another Stylelint module. It defaults to `"stylelint"`.
- Every Stylelint option you pass is forwarded to `stylelint.lint`, so `fix`, `cache` and the rest can sit in the same object.
