# vite-plugin-stylelint

A Vite plugin that runs Stylelint against the modules Vite processes. Published from a monorepo whose only published package is `packages/core`.

## Project

- **Runtime.** Repo toolchain needs Node `^22.22.2 || >=24.15.0` (root `engines`); `.node-version` is `24` and CI tests 22, 24 and 26. The published package declares `engines.node: "^20.19.0 || >=22.12.0"`, the same range as Vite 8. Stylelint 18 needs a newer Node, but that is the user's install choice.
- **Package manager.** pnpm 12, pinned by `packageManager: pnpm@12.18.0`; `preinstall` runs `only-allow pnpm`. Settings live in `pnpm-workspace.yaml`, not `.npmrc` (pnpm 12 reads only auth, registry, TLS, proxy and `local-address` from `.npmrc`).
- **Dependency versions.** Every `dependencies`/`devDependencies` entry is written as `catalog:` (peer ranges and `workspace:*` are the exceptions). Bump the version in the `catalog:` map of `pnpm-workspace.yaml`; editing a member's `package.json` version string breaks the convention.
- **Build.** tsdown emits two entries from `packages/core/tsdown.config.ts`: `index.ts` + `worker.ts` as ESM only (`index.mjs` / `index.d.mts`, `worker.mjs` / `worker.d.mts`, and a shared `linter-<hash>.mjs` chunk), and `client/runtime.ts` as a browser-only ESM bundle (`dist/client-runtime.js`, no types) that `index.ts` inlines via `readFileSync`. The public entry is ESM only: `exports["."].types` and `exports["."].default`. There is no CommonJS entry.
- **Peer dependencies** (`packages/core`): `stylelint ^18`, `vite ^8`. There are no optional peers. Narrowing a peer range is a user-facing change.
- **Workspace.** `docs`, `packages/*`, `examples/*`. Only `packages/core` is published; `docs` and `examples/react-ts` are private. `dist/` is git-ignored and never committed.

## Commands

```bash
pnpm install           # workspace install; pnpm 12 verifies the lockfile against supply-chain policy
pnpm build             # rimraf packages/*/dist, then tsdown per package
pnpm dev               # tsdown --watch for packages/* — required while working on an example
pnpm test              # vitest run (no config file; picks up **/*.test.ts)
pnpm test:coverage     # same, with @vitest/coverage-v8
pnpm typecheck         # tsc --noEmit, then tsc --noEmit inside docs/
pnpm check             # ultracite check (Biome): report only
pnpm fix               # ultracite fix (Biome): apply safe fixes
pnpm docs:dev          # rspress dev for docs/
pnpm docs:build        # rspress build; also emits llms.txt and one .md per page
pnpm -C examples/react-ts run build   # needs `pnpm build` first, see below
```

`pnpm build` must run before any example builds or runs: the example resolves `vite-plugin-stylelint` through `packages/core`'s `exports`, which points at `dist/`, so an unbuilt tree fails with `TS2307: Cannot find module 'vite-plugin-stylelint'`.

## Architecture

| Module                                  | Role                                                                                                                                                                                                                                                                                                   |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `packages/core/src/index.ts`            | The Vite plugin object. Wires `apply`, `configResolved`, `configureServer`, `buildStart`, `resolveId`, `load`, `transformIndexHtml`, `transform`, `buildEnd`, `closeBundle` and `closeWatcher`; owns the overlay handshake state and the worker instance.                                              |
| `packages/core/src/linter.ts`           | The deep module. `createLinter(resolved, adapters, root)` returns `{ invalidate, lint, lintAll, lintMany, remove, reset }`; also exports `filterResults`, `buildOverlayPayload`, `OverlayManager`, `shouldIgnoreModule` for testing. Owns the scan cache and lint batch scheduler; no Vite hooks.      |
| `packages/core/src/worker.ts`           | Worker adapter, around 100 lines. Coalesces `lint` messages in a short window into one `lintMany` job, queues jobs, answers `flush` after the queue drains, runs `lintAll` on `reset`, and posts overlay payloads and serialized errors to the main thread. It sends a repeated error object one time. |
| `packages/core/src/client/preamble.ts`  | Builds the inline `<script>` that imports the runtime virtual module and calls `inject()`.                                                                                                                                                                                                             |
| `packages/core/src/client/runtime.ts`   | Browser side of the custom overlay. Standalone ESM, Shadow DOM, zero imports at runtime; keeps panel scroll position on updates.                                                                                                                                                                       |
| `packages/core/src/types.ts`            | Public option types plus `ResolvedOptions`, `PluginOptions` and `SeverityOptions`. JSDoc here is bilingual (English block, then Chinese) and is the source the docs site mirrors.                                                                                                                      |
| `packages/core/src/constants.ts`        | Plugin name, Stylelint severity strings, WebSocket event names and the virtual module ID.                                                                                                                                                                                                              |
| `packages/core/src/utils.ts`            | `getOptions`, which splits user options into `{ plugin, stylelint }`; pattern normalization and root-based filter compilation.                                                                                                                                                                         |
| `packages/core/src/serialized-error.ts` | Serializes `Error` (name, message, stack and cause chain) across the worker boundary and rebuilds it on the main thread.                                                                                                                                                                               |

### Options share one namespace with Stylelint

`StylelintPluginOptions` extends every `StylelintLinterOptions` field except `formatter`, which widens to accept a path string. Plugin options and Stylelint options live in one flat object for the user, but `getOptions` splits them into `ResolvedOptions { plugin, stylelint }`: plugin-owned fields are defaulted in `plugin`, while `cache` (default `true`), `cwd`, `fix` and the rest of Stylelint's linter options stay in `stylelint`. `createLinter` spreads only `resolved.stylelint` into `stylelint.lint()`, so no plugin key can leak into Stylelint. `formatter` stays in `plugin`: the plugin formats the filtered results itself and gives Stylelint a no-op formatter. Adding a plugin option takes three edits:

1. the field in `StylelintPluginOptions` (`types.ts`), with bilingual JSDoc,
2. its default in `getOptions` (`utils.ts`),
3. `filterResults` plus a test if it affects filtering or severity, and both guide pages if it is documented.

### `context` is per call, never captured

Vite runs `transform` hooks concurrently. The linter takes a `LinterContext` as an argument on every `lint`/`lintAll` call; a captured closure would be overwritten between concurrent lints and emit to the wrong module. A transform passes `this`, the serve `buildStart` passes a non-throwing logger adapter, and the worker omits it and emits to stdout.

### Patterns resolve against the Vite root

`createLinter` takes the Vite root as its third argument and builds the module filter from the same root-based regular expressions that the hook filter uses. Stylelint resolves the `files` of a full-project scan from its `cwd` option, so the linter sets `cwd` to the root when the user did not set one. When the user did set `cwd`, the full scan resolves its patterns against the root first, because Stylelint would otherwise read them from that other base.

This base is a breaking change: a project whose root differs from `process.cwd()` now selects a different set of files. Ship it with a major version.

The default `exclude` is `**/node_modules/**`, which excludes nested `node_modules` directories; virtual modules are always ignored by `shouldIgnoreModule`. Empty patterns are dropped, and an empty pattern list selects nothing (the hook filter uses `NEVER_MATCH`, because Vite reads an empty list as "no restriction").

The `transform` hook filter is a different matcher: Vite resolves a plain string pattern against `process.cwd()`. `utils.ts#toRootFilterRegExps` compiles the patterns into regular expressions that carry the root, and `configResolved` replaces them. The linter filter is built from the same expressions, so both filters accept exactly the same modules. Each expression ends with an optional query (`(?:\?.*)?$`). Vite adds a query to many style ids (`a.css?inline`, `App.vue?type=style`); without that suffix, both filters skip those modules. `utils.test.ts` and the `Vite build` tests in `index.integration.test.ts` cover this.

Stylelint writes fixes inside `lint()`, so filtering its results afterwards is too late. A full-project scan therefore passes every `exclude` pattern to Stylelint as a negated glob (`!pattern`), and an excluded file is neither reported nor rewritten.

### Custom overlay handshake

Under `serve` with `customOverlay` on, `index.ts` injects the runtime via `transformIndexHtml`, then waits for a `vite:stylelint:runtime-loaded` ping over the Vite WebSocket before pushing `vite:stylelint:overlay` payloads. When `server.hmr` or `server.ws` is disabled, `configResolved` warns once and disables the custom overlay, so output falls back to the terminal/native overlay path.

Payloads that arrive before the ping, or before `configureServer` runs, are buffered in `pendingPayload` and replayed on the ping. Worker payloads take the same path, so the degrade warning also works in worker mode.

The degrade timer starts when an HTML entry is served. No ping within `OVERLAY_DEGRADE_GRACE_MS` (2000 ms) means the runtime could not load (CSP, script error, DOM-less SSR). The plugin warns once and stops pushing; a later ping resumes pushes. `closeBundle` clears the timer. A server that never serves an HTML entry (mini-program) gets no warning and no overlay.

In this mode `index.ts` passes an `emit` adapter that writes to `console.log`, so `report` never reaches `context.error`/`context.warn` — doing so would trigger the native overlay the custom one replaces.

The WebSocket event names live in `constants.ts`. `client/runtime.ts` imports them from there; `constants.ts` has only type imports, so the browser bundle stays standalone without a second copy.

### `filterResults` is pure

`filterResults(linterResult, options)` returns `{ results, textType, errored }` with no I/O and no Stylelint instance, which is why it carries the emit-filter tests. It does not mutate its input. It keeps results with warnings, `invalidOptionWarnings`, `parseErrors` or `deprecations`; configuration problems always count as errors and always use the error channel, even when `emitError` is off. `textType` uses the effective severity after both flips: a promoted warning counts as an error even when `emitErrorAsWarning` is also on, and a flipped error does not. `report` passes a copy with the filtered results and `errored` to the formatter.

### Worker lifecycle

`ensureWorker` validates that every option survives `structuredClone` before creating the worker, and throws an error naming blocked keys instead of a raw `DataCloneError`. A worker that crashes is cleared and recreated lazily on the next lint.

`buildEnd` waits for the worker to finish pending lint jobs. A normal build stops the worker in `buildEnd`, and `closeBundle` stops any remaining worker when `isWatchMode` is `false`. Watch mode keeps a flushed worker across rebuilds, sends `reset` in `buildStart` to clear scan caches and rerun `lintOnStart`, and stops the worker in `closeWatcher`. If a flush times out, `buildEnd` stops the worker so the next rebuild creates a new one. The flush limit is 120 s in `build` and 10 s in `serve`; after that, `index.ts` logs a warning. With `lintDirtyOnly: false`, the linter shares one full-project scan per build, including a scan started by `lintOnStart`. A successful scan records its files, and later transforms reuse those results until a watcher change or `invalidate` drops the path. `scanEpoch` and `changeSeq` discard stale results from scans invalidated mid-flight. With `fix: true`, the cache stores post-fix results.

Transform ids that arrive in one short window are batched. In the main thread, concurrent `lint(id, context)` calls coalesce in the linter and keep each module's context; in the worker, `lint` messages coalesce into one `lintMany(ids)` job. Each batch runs one Stylelint call and one overlay `upsert`.

A delete must also leave the custom overlay. An `unlink` or `unlinkDir` event calls `linter.remove`, which drops the entry of that file or directory and everything below it. In worker mode the plugin sends a `remove` message instead. A full scan replaces the overlay table, so a file that is no longer on disk loses its entry there too.

### Worker color

A worker's stdout is a pipe, so picocolors disables color at module load. `getWorkerEnv` forwards the main thread's color support, honors `NO_COLOR`/`FORCE_COLOR`, and forces color only when the parent is a TTY.

### `.vue` / `.svelte` differ from the ESLint plugin

Stylelint lints `<style>` blocks, so `x.vue?type=style` / `y.svelte?type=style` submodules are kept and plain `.vue`/`.svelte` modules are ignored. See `shouldIgnoreModule`.

## Conventions

- **Lint.** Biome through `ultracite` (`biome.json` extends `ultracite/biome/core` and `ultracite/biome/react`, trailing commas everywhere). `biome.json` excludes `**/examples` and `**/.pi`. There is no git hook: CI runs `pnpm check` and `.vscode/settings.json` formats on save, nothing else enforces it locally.
- **Comments and docs.** Public option JSDoc in `types.ts` and the guide pages in `docs/docs/*/guide/options.md` are mirrored in English and Chinese; change both in the same commit. File comments are English.
- **Tests.** Vitest at the behavior boundary. `linter.test.ts` covers the pure helpers with hand-built `LinterResult` fixtures. `linter.integration.test.ts` runs the installed Stylelint against a temp directory — extend it rather than mocking Stylelint's API shape, since it is what catches a Stylelint major breaking the plugin. `index.integration.test.ts` builds `dist` with `tsdown` in `beforeAll` and runs the plugin through Vite's `build` and `createServer` APIs, or calls its hooks directly. `client/runtime.test.ts` runs the overlay runtime under `happy-dom`; `client/preamble.test.ts` covers inline script escaping. `docs.test.ts` checks that both `options.md` locales document the exact option heading set. `test-fixtures.ts` builds a counting Stylelint module for batch and watch-reuse tests. Use `mkdtemp` + `tmpdir` and clean up in `afterEach`.
- **Docs site.** Rspress, content root `docs/docs/`, one directory per locale (`en`, `zh`). Nav and sidebar come from `_nav.json` and `_meta.json` in each locale directory, not from the config. `en` is the default locale so its routes carry no prefix; `zh` keeps `/zh/`. Page URLs are stable — `/guide/*` and `/zh/guide/*` — so keep file names when editing.
- **Commits.** Conventional Commits (`feat:`, `fix:`, `refactor:`, `docs:`, `chore:`). `pnpm release` runs lerna version on `main` after `preversion` (`fix`, `typecheck`, `test`).
