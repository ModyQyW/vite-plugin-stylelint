# Change Log

All notable changes to this project will be documented in this file.
See [Conventional Commits](https://conventionalcommits.org) for commit guidelines.

## [7.1.0](https://github.com/ModyQyW/vite-plugin-stylelint/compare/v7.0.1...v7.1.0) (2026-12-30)

### Features

* **core:** export FilterPattern type ([f137919](https://github.com/ModyQyW/vite-plugin-stylelint/commit/f1379199ece6d583f1c08c210e9bfb79d2eccb4c)) - by @ModyQyW

### Bug Fixes

* **core:** guard stale scans, defer scan cache on errors, and allow Windows watch paths ([71e7437](https://github.com/ModyQyW/vite-plugin-stylelint/commit/71e74377ed61253aca1457df86aa383f22e410af)) - by @ModyQyW
* **core:** harden custom overlay base path, diagnostics, and runtime UX ([3edd1cd](https://github.com/ModyQyW/vite-plugin-stylelint/commit/3edd1cd44caad32eb7edce7ad7b6e7b7fbee0877)) - by @ModyQyW
* **core:** isolate batched transform errors, retry failed scans, and align scan globs ([29545f6](https://github.com/ModyQyW/vite-plugin-stylelint/commit/29545f6e6d312fb478c949e877ae5c0b9753654d)) - by @ModyQyW
* **core:** preserve overlay scroll position and harden runtime config ([049f16c](https://github.com/ModyQyW/vite-plugin-stylelint/commit/049f16c195b6355490efa8d86e6ad7c6329c4549)) - by @ModyQyW
* **core:** stop serve worker on build.watch, batch worker IPC, and gate worker overlay ([99e4eb9](https://github.com/ModyQyW/vite-plugin-stylelint/commit/99e4eb913a4b00f5950badb676ddfadff70bd3ad)) - by @ModyQyW

## [7.0.1](https://github.com/ModyQyW/vite-plugin-stylelint/compare/v7.0.0...v7.0.1) (2026-12-25)

### Bug Fixes

* **core:** handle lint errors, formatters, and worker lifecycle ([a65bf93](https://github.com/ModyQyW/vite-plugin-stylelint/commit/a65bf93c81bb0fb1b31451a650cc526f57560ff9)) - by @ModyQyW

## [7.0.0](https://github.com/ModyQyW/vite-plugin-stylelint/compare/v6.4.1...v7.0.0) (2026-12-10)

### ⚠ BREAKING CHANGES

* **core:** publish an ESM-only package for Vite 8 and Stylelint 18
* **core:** resolve the include and exclude patterns against the Vite root

### Features

* **core:** accept a query suffix in the module filters ([27ccf7b](https://github.com/ModyQyW/vite-plugin-stylelint/commit/27ccf7b3b439a139f816c545420c60d626c53e38)) - by @ModyQyW
* **core:** publish an ESM-only package for Vite 8 and Stylelint 18 ([5d68c5f](https://github.com/ModyQyW/vite-plugin-stylelint/commit/5d68c5f00f2c71febeaaf0d5e0a8ef3c35e6d547)) - by @ModyQyW
* **core:** resolve the include and exclude patterns against the Vite root ([5b8c35d](https://github.com/ModyQyW/vite-plugin-stylelint/commit/5b8c35d1deea0e1498fbc4caff70523a75a662fd)) - by @ModyQyW

## [6.4.1](https://github.com/ModyQyW/vite-plugin-stylelint/compare/v6.4.0...v6.4.1) (2026-12-10)

### Features

* **docs:** rename the Why page and answer why not ([c28292e](https://github.com/ModyQyW/vite-plugin-stylelint/commit/c28292e0f9cf5836fe0d16952b5d321b78c72c08)) - by @ModyQyW

### Bug Fixes

* **core:** build the integration test glob with forward slashes ([51d7739](https://github.com/ModyQyW/vite-plugin-stylelint/commit/51d773996ff427ae7bfa580cc5368975a0fafde6)) - by @ModyQyW
* **core:** keep excluded files out of full-project scans ([2fe33b2](https://github.com/ModyQyW/vite-plugin-stylelint/commit/2fe33b2f686e872ada69b396ea220c6a96db0f9a)) - by @ModyQyW
* **core:** keep the overlay in step with the files on disk ([5a533cb](https://github.com/ModyQyW/vite-plugin-stylelint/commit/5a533cb19f7048411142be78c168c1fcf736ecae)) - by @ModyQyW
* **core:** keep the severity of each message in the overlay ([62c2652](https://github.com/ModyQyW/vite-plugin-stylelint/commit/62c2652e3269272271a9fa02d1c42ac44e1e1b60)) - by @ModyQyW
* **core:** let the worker finish its lint jobs before the build ends ([78246de](https://github.com/ModyQyW/vite-plugin-stylelint/commit/78246de1ebc866f654b092bd2f86a7c5eae9f387)) - by @ModyQyW
* **core:** make the overlay badge a button and check the overlay options ([d52da47](https://github.com/ModyQyW/vite-plugin-stylelint/commit/d52da47ba2f4d2f24caa70bb1cc416c168a302d8)) - by @ModyQyW
* **core:** report a Stylelint start failure ([c62f0b5](https://github.com/ModyQyW/vite-plugin-stylelint/commit/c62f0b5752d65743a629e97716d6ce9a8b143915)) - by @ModyQyW

### Performance Improvements

* **core:** share one full-project scan per build ([6820038](https://github.com/ModyQyW/vite-plugin-stylelint/commit/682003811031693d45d76454e56ceeb64327cac3)) - by @ModyQyW

## [6.4.0](https://github.com/ModyQyW/vite-plugin-stylelint/compare/v6.3.0...v6.4.0) (2026-11-12)

### Features

* **core:** support stylelint 18 ([28189f7](https://github.com/ModyQyW/vite-plugin-stylelint/commit/28189f7fe62878457c3d817364ae7c002248eeb5)) - by @ModyQyW

## [6.3.0](https://github.com/ModyQyW/vite-plugin-stylelint/compare/v6.2.0...v6.3.0) (2026-06-23)

### Features

* **core:** add customOverlay option for browser-native Stylelint overlay ([5e6aa93](https://github.com/ModyQyW/vite-plugin-stylelint/commit/5e6aa93e9d8ccdb18a1c27166c6151ca971623e7)) - by @

## [6.2.0](https://github.com/ModyQyW/vite-plugin-stylelint/compare/v6.1.0...v6.2.0) (2026-06-23)

**Note:** Version bump only for package monorepo

## [6.1.0](https://github.com/ModyQyW/vite-plugin-stylelint/compare/v6.0.4...v6.1.0) (2026-03-19)

### Features

* support vite 8 ([1a47067](https://github.com/ModyQyW/vite-plugin-stylelint/commit/1a470675511bfc4a88549563c9054eeefc560770)) - by @

### Bug Fixes

* fix types usage ([efcfaea](https://github.com/ModyQyW/vite-plugin-stylelint/commit/efcfaea2f99c70811ebc3abfde1e1cef24dd71b0)) - by @

## [6.0.4](https://github.com/ModyQyW/vite-plugin-stylelint/compare/v6.0.3...v6.0.4) (2026-01-20)

**Note:** Version bump only for package monorepo

## [6.0.3](https://github.com/ModyQyW/vite-plugin-stylelint/compare/v6.0.2...v6.0.3) (2026-01-20)

**Note:** Version bump only for package monorepo

## [6.0.2](https://github.com/ModyQyW/vite-plugin-stylelint/compare/v6.0.1...v6.0.2) (2025-07-09)

### Bug Fixes

* fix exports ([6110eef](https://github.com/ModyQyW/vite-plugin-stylelint/commit/6110eefe88e75dce4f9589b0e597b2e5e55ac5cc)) - by @ModyQyW

## [6.0.1](https://github.com/ModyQyW/vite-plugin-stylelint/compare/v6.0.0...v6.0.1) (2025-07-04)

### Bug Fixes

* support vite 7 ([52fb9c3](https://github.com/ModyQyW/vite-plugin-stylelint/commit/52fb9c322ddbb14d46cd584c0919f75ad2fcc68b)) - by @

## [6.0.0](https://github.com/ModyQyW/vite-plugin-stylelint/compare/v6.0.0-beta.2...v6.0.0) (2024-11-26)

**Note:** Version bump only for package monorepo

## [6.0.0-beta.2](https://github.com/ModyQyW/vite-plugin-stylelint/compare/v6.0.0-beta.1...v6.0.0-beta.2) (2024-11-08)

### Bug Fixes

* correct id & filePath params ([9c78976](https://github.com/ModyQyW/vite-plugin-stylelint/commit/9c7897659e63b4443569c72ca13b5ffe0b782a57)) - by @

## [6.0.0-beta.1](https://github.com/ModyQyW/vite-plugin-stylelint/compare/v6.0.0-beta.0...v6.0.0-beta.1) (2024-10-19)

**Note:** Version bump only for package monorepo

## [6.0.0-beta.0](https://github.com/ModyQyW/vite-plugin-stylelint/compare/v5.3.1...v6.0.0-beta.0) (2024-10-14)

### ⚠ BREAKING CHANGES

* remove chokidar, introduce another way to handle imported style files

### Features

* remove chokidar, introduce another way to handle imported style files ([17f3d5d](https://github.com/ModyQyW/vite-plugin-stylelint/commit/17f3d5d9955fd98e28ac36ac70b413b5225903af)) - by @ModyQyW

### Bug Fixes

* fix wrong colorize ([55eb4c3](https://github.com/ModyQyW/vite-plugin-stylelint/commit/55eb4c36e8e439810e4cad9bc5186552cb41fbf1)) - by @ModyQyW
* remove extra parsing ([68906c1](https://github.com/ModyQyW/vite-plugin-stylelint/commit/68906c1be6d4c679f69c16d43af99546f8cc8a8f)) - by @ModyQyW
* stylelintInstance may not be initialized when calling lintFiles in the worker ([2caf01c](https://github.com/ModyQyW/vite-plugin-stylelint/commit/2caf01c21c16e365f5929f0fbf5523af7bf703ac)) - by @ModyQyW
* terminate worker if possible ([acd43ca](https://github.com/ModyQyW/vite-plugin-stylelint/commit/acd43caa49e628468d318679633ca4f73158ac2e)) - by @ModyQyW

## 5.3.1 (2023-12-19)

* fix: remove linterResult spread to avoid annoying warnings

## 5.3.0 (2023-12-09)

* feat: support stylelint@16

## 5.2.1 (2023-11-17)

* chore: update `peerDependencies`

## 5.2.0 (2023-10-23)

* feat: support `rollup@4` and `vite@5`, **ATTENTION**: `rollup@4` is supported since `vite@5.0.0-beta.10`

## 5.1.1 (2023-08-23)

* fix: fix wrong ignored when enable `chokidar`

## 5.1.0 (2023-08-21)

## 5.0.1 (2023-08-21)

I want to publish `5.1.0` but sorry 😅

* feat: add `test` option

## 5.0.0 (2023-08-16)

I completely rewrote the plugin. It's still backward compatible, but there is still a possibility that the changes may affect some projects. So I bumped a major version.

* feat: add `lintDirtyOnly` option
* feat: add `debug`
* types: add descriptions
* docs: update README
* feat!: update **internal functions**

## 4.3.0 (2023-03-09)

* feat: export more types

## 4.2.0 (2023-02-10)

* build: switch to `unbuild`
* feat: support `stylelint@15`
* feat: improve types

## 4.1.8 (2023-01-31)

* fix: fix worker initial and close

## 4.1.7 (2023-01-30)

* fix: use `__dirname` directly by accident
* build: update minify and generate sourcemap

## 4.1.6 (2023-01-10)

* perf: better emit handling

## 4.1.5 (2023-01-04)

* build: switch to rollup
* fix: lint some files twice or more

## 4.1.4 (2022-12-27)

* fix: fix judge order

## 4.1.3 (2022-12-16)

* perf: remove extra console
* perf: worker message params

## 4.1.2 (2022-12-16)

* fix: fix wrong customPrint color

## 4.1.1 (2022-12-16)

* perf: internal function params

## 4.1.0 (2022-12-16)

* feat: add `lintInWorker` option
* perf: output syntax
* perf: internal function params
* perf: chokidar initial judgement

## 4.0.4 (2022-12-14)

* perf: improve code

## 4.0.3 (2022-12-14)

* fix: fix build

## 4.0.2 (2022-12-13)

* fix: fix build

## 4.0.1 (2022-12-11)

* fix: correct reading stylelint instance

## 4.0.0 (2022-12-09)

* feat: support `vite@4`
* feat!: require `node>=14.18`
* feat!: `build` option defaults to `false`
* feat!: `cacheLocation` option defaults to `.stylelintcache`
* feat: esm by default
  * don't be afraid as commonjs is also supported

## 3.3.3 (2022-12-05)

* perf: improve output syntax

## 3.3.2 (2022-12-04)

* fix: fix Stylelint options lost

## 3.3.1 (2022-12-02)

* fix: fix wrong behavior when enable `lintOnStart` and `chokidar`
* perf: split `print`, `contextPrint` and `customPrint` functions
* perf: split `pluginName` variable
* perf: improve naming

## 3.3.0 (2022-11-29)

* feat: add `chokidar` option

## 3.2.0 (2022-11-28)

* feat: add `dev` and `build` options

## 3.1.1 (2022-11-26)

* fix: fix build

## 3.1.0 (2022-11-25)

* refactor
* feat: add `formatter` option

## 3.0.10 (2022-11-25)

* revert: revert `perf: reduce dependencies`, which breaks vite@2

## 3.0.9 (2022-11-24)

* perf: reduce dependencies

## 3.0.8

* fix: fix build

## 3.0.7

* perf: use `config.cacheDir` to get default `cacheLocation`

## 3.0.6

* fix: pass `ctx` to lintFiles method

## 3.0.5

* fix: warning styles

## 3.0.4

* perf: warn when `lintOnStart` is true

## 3.0.3

* perf: import path from `node:path` instead of `path`
* fix: fix `type: "module"` support

## 3.0.2

Just update `peerDependencies` in `package.json`.

## 3.0.1

* fix: fix type

## 3.0.0

This version supports vite@2 and vite@3. The breaking changes are caused by aligning behaviors with `Stylelint` Node.js API.

* feat!: remove `throwOnError` and `throwOnWarning` options (marked as `deprecated` before)
* feat!: `include` and `exclude` options now accept `string | string[]` only to align with `stylelint.lint`
* feat: add `lintOnStart` option
* feat: exclude `virtual:` by default

## 2.3.1

* fix: show error message when importing `stylelint` if possible
* fix: include `shims` into `dist`

## 2.3.0

* feat: support `vite@3`
* feat: ignore virtual modules
* perf: not to add `build.outDir` into `exclude`
* fix: fix `then` handling

## 2.2.3

* fix: revert [bee0a28](https://github.com/ModyQyW/vite-plugin-stylelint/commit/bee0a28b7691090e02d73e979bf62c27510a960d), closes [#8](https://github.com/ModyQyW/vite-plugin-stylelint/issues/8)

## 2.2.2

* fix: remove `allowSyntheticDefaultImports` and `esModuleInterop` in `tsconfig.json`, closes [#5](https://github.com/ModyQyW/vite-plugin-stylelint/issues/5)

## 2.2.1

* fix: try to fix `warning` output
* fix: fix regressions

## 2.2.0

* feat: include `.svelte` files by default

## 2.1.0

* perf: better output format
* feat: add `emitErrorAsWarning` and `emitWarningAsError` options

## 2.0.2

* fix: fix `index.html` dealing

## 2.0.1

* fix: fix `FilterPattern` type may be lost

## 2.0.0

* feat: bring back `throwOnError` and `throwOnWarning`

The plugin recommends `emitError` / `emitWarning` instead of `throwOnError` / `throwOnWarning` now. However, you can stay with `throwOnError` / `throwOnWarning` safely. This is actually a backward-compatible version update.

## 2.0.0-beta.0

* feat: support Stylelint options

### Breaking Changes

* `throwOnError` -> `emitError`
* `throwOnWarning` -> `emitWarning`

## 1.3.0-beta.1

* fix: `cacheLocation` use relative path

## 1.3.0-beta.0

* feat: add `stylelintPath` option

## 1.2.0

* feat: add `cacheLocation` option
* fix: fix script

## 1.1.3

* perf: minify dist by default
* fix: stricter `include`
* fix: ignore `index.html` `<style>`
* fix: fix vue example scripts
* chore: update workflow

## 1.1.2

## 1.1.1

## 1.1.1-beta.0

* fix: Fix internal parameter passing, closes [#1](https://github.com/ModyQyW/vite-plugin-stylelint/issues/1)
* chore: add `package.json` exports

## 1.1.0

* feat: support `.styl` by default
* perf: remove useless code
* chore: remove workflow

## 1.0.4

* fix: fix import

## 1.0.3

* Merge remote-tracking branch 'upstream/main'

## 1.0.2

* chore: update example
* chore: update tsconfig

## 1.0.1

* chore: update `package.json` keywords

## 1.0.0

Initial release.
