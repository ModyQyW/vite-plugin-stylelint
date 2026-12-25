# Contributing to vite-plugin-stylelint

Thanks for your interest in contributing! This guide covers the architecture and how to set up a local development environment.

## Prerequisites

- Node.js 24 (`.node-version`; root `engines` allows `^22.22.2 || >=24.15.0`, and CI tests 22, 24 and 26).
- pnpm 12 (enforced via `only-allow`). `packageManager` in `package.json` pins the exact version.
- Stylelint v18 if you want to run the example.

## Local development

```sh
# 1. Clone and install
git clone https://github.com/ModyQyW/vite-plugin-stylelint.git
cd vite-plugin-stylelint
pnpm install

# 2. Start the core package in watch mode (rebuilds dist/ on every change)
pnpm dev

# 3. In another terminal, run the example against the local build
pnpm -C examples/react-ts dev
# or: pnpm -C examples/react-ts build
```

The example links to the core package via `workspace:*`, so it consumes whatever is in `packages/core/dist/`. Keep `pnpm dev` running while you iterate.

### Useful scripts

| Command          | Purpose                                                          |
| ---------------- | ---------------------------------------------------------------- |
| `pnpm dev`       | Watch-build all packages                                         |
| `pnpm build`     | One-shot build (tsdown → `dist/`)                                |
| `pnpm typecheck` | `tsc --noEmit` for the repo and for the docs site                |
| `pnpm test`      | Run vitest once                                                  |
| `pnpm fix`       | Auto-fix formatting and safe lint findings (Biome via ultracite) |
| `pnpm check`     | Report lint and formatting problems without fixing               |
| `pnpm docs:dev`  | Run the Rspress docs site locally                                |

### Verifying a change

Before opening a PR, run the same commands CI runs:

```sh
pnpm fix && pnpm check && pnpm typecheck && pnpm test && pnpm build && pnpm docs:build && pnpm -r --filter=./examples/* run build
```

The last command builds the example with the local plugin build, so it catches runtime problems the unit tests cannot see.

`pnpm test` includes `linter.integration.test.ts`, which lints a temporary project with the installed Stylelint. A breaking change in Stylelint's Node API fails there instead of in a user's build.

## Architecture

The plugin runs Stylelint over the modules Vite processes. The coordination lives in one deep module (`Linter`); two thin adapters drive it depending on the `lintInWorker` option.

```mermaid
flowchart TD
  subgraph Adapters["Adapters (know Vite, drive the lifecycle)"]
    Index["index.ts<br/>main-thread adapter"]
    Worker["worker.ts<br/>worker adapter"]
  end

  subgraph Linter["Linter deep module (linter.ts)"]
    CreateLinter["createLinter(resolved, adapters, root)<br/>lint(ids) / lintMany(ids) / lintAll() / reset()"]
    LintFiles["lintFiles<br/>batch scheduler + scan cache<br/>lint (exclude as negated globs) → filter → report"]
    FilterResults["filterResults<br/>plain data: (linterResult, options) → { results, textType, errored }"]
    Report["report<br/>format + emit (context.error / console.log)"]
    ShouldIgnore["shouldIgnoreModule<br/>virtual / filter / vue-svelte style semantics"]
  end

  Stylelint[("stylelint instance<br/>+ formatter")]
  Client["client/<br/>overlay runtime + preamble"]

  Index -- "lint(ids) / lintAll()" --> CreateLinter
  Worker -- "lint(id) / lintMany(ids) / lintAll() / reset" --> CreateLinter
  Index -. "injects the runtime (serve + customOverlay)" .-> Client
  CreateLinter --> LintFiles
  LintFiles --> ShouldIgnore
  LintFiles --> FilterResults
  LintFiles --> Report
  LintFiles --> Stylelint
```

### Module responsibilities

| Module                | Role                                                                                                                                                                                                                                                                                                                                                                | Knows about                                                |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `index.ts`            | Main-thread adapter. Holds `worker` / `linter` and wires the Vite hooks (`apply`, `configResolved`, `configureServer`, `buildStart`, `resolveId`, `load`, `transformIndexHtml`, `transform`, `buildEnd`, `closeBundle`, `closeWatcher`). Batches the transform id with its watch files, reuses the linter and worker in watch mode, and runs the overlay handshake. | Vite plugin lifecycle, worker lifecycle, overlay handshake |
| `worker.ts`           | Worker adapter. Coalesces `lint` messages in a short window into one `lintMany` job, queues jobs, answers `flush` after the queue drains, runs `lintAll` on `reset`, and forwards overlay payloads and serialized errors to the main thread. Around 100 lines.                                                                                                      | Node `worker_threads` only                                 |
| `linter.ts`           | The deep module. Owns `createLinter`, `lintMany`, `reset`, the scan cache and lint batch scheduler, `filterResults` (pure, exported for testing), `OverlayManager`, `report`, `shouldIgnoreModule` (exported for testing) and every private collaborator.                                                                                                           | Stylelint only, no Vite or worker concepts                 |
| `utils.ts`            | `getOptions`, which splits user options into `{ plugin, stylelint }`; pattern normalization and root-based filter compilation.                                                                                                                                                                                                                                      | The option shape only                                      |
| `serialized-error.ts` | Serializes `Error` (name, message, stack and cause chain) across the worker boundary and rebuilds it on the main thread.                                                                                                                                                                                                                                            | `Error` only                                               |
| `client/`             | Browser side of the custom overlay. `preamble.ts` builds the inline bootstrap script; `runtime.ts` is a standalone ESM bundle (Shadow DOM, no imports) that renders the panel and answers the WebSocket handshake.                                                                                                                                                  | The DOM, the plugin's WebSocket events                     |

### Key design rules

- **The `Linter` is the only place that schedules a lint pass.** Adapters translate their outside world (Vite hooks, worker messages) into `lint(ids)` / `lintMany(ids)` / `lintAll()` calls. They never assemble `stylelint.lint(...)` plus a formatter themselves.
- **`context` is a per-call parameter, not a captured closure.** Vite runs transform hooks concurrently, so a shared context would be overwritten between concurrent lints and emit would reach the wrong module's `PluginContext`. The main-thread adapter passes `this` at call time, and the serve `buildStart` hook passes a non-throwing logger adapter; the worker omits it and emits to stdout only.
- **`adapters` is the seam between the two adapters.** `createLinter(resolved, adapters, root)` takes an optional `emit` (how to write formatted text), `onOverlayPayload` (where structured overlay data goes) and `onError` (where a Stylelint start failure goes).
- **Transform ids are batched in a short window.** In the main thread, concurrent `lint(id, context)` calls coalesce in the linter and keep each module's context; in the worker, `lint` messages coalesce into one `lintMany(ids)` job. Each batch runs one Stylelint call and one overlay `upsert`.
- **`buildEnd` flushes the worker and watch rebuilds reuse it.** The worker queues lint jobs; a `flush` message resolves only after the queue drains. The wait is limited to 120 s in build and 10 s under `serve`; after that, `index.ts` warns and terminates the worker. A normal build stops the worker in `buildEnd`; `closeBundle` stops any remaining worker when not in watch mode. In watch mode `buildStart` reuses the worker and the linter, sends `reset` to clear scan caches and start `lintOnStart` again, and `closeWatcher` stops the worker when the watcher closes. Options are checked for structured-cloneability before the worker starts, and a crashed worker is recreated lazily on the next lint.
- **Full-project scans are shared within a build.** With `lintDirtyOnly: false`, the first scan serves later transforms, and `lintOnStart` can request that scan. A successful scan records its files; later transforms reuse the result until a watcher change or `invalidate` drops the path, and `fix: true` caches the post-fix results. Each watch rebuild resets the scan. A full scan replaces the overlay table, so a file that is no longer on disk loses its entry.
- **Excluded files never reach Stylelint.** Stylelint writes fixes inside `lint()`, so a full-project scan passes each `exclude` pattern as a negated glob. An excluded file is neither reported nor rewritten.
- **`filterResults` works on plain data.** `(linterResult, options) → { results, textType, errored }`, no I/O and no Stylelint instance, which is why it carries the tests for the emit-filter and textType logic. It does not mutate its input. Invalid option warnings and parse errors are kept and always use the error channel. `textType` uses the effective severity after both flips: a promoted warning counts as an error even when `emitErrorAsWarning` is also on, and a flipped error does not. `report` (format + emit) stays private; `createLinter` and the example cover it.
- **Worker color matches the main thread.** A worker's stdout is a pipe, not a TTY, so picocolors disables color at module load. `index.ts` passes the main thread's color support through `getWorkerEnv`, honors explicit user overrides (`NO_COLOR` / `FORCE_COLOR`), and forces color on only when the parent is a TTY.
- **`.vue` / `.svelte` style semantics are the opposite of the ESLint plugin.** Stylelint lints `<style>` blocks, so `xxx.vue?type=style` / `yyy.svelte?type=style` modules are kept while plain `.vue` / `.svelte` modules are ignored. See `shouldIgnoreModule`.
- **Plugin options and Stylelint options share one namespace.** `StylelintPluginOptions` extends every `StylelintLinterOptions` field except `formatter`, which widens to accept a path string. `getOptions` splits the user object into `ResolvedOptions { plugin, stylelint }`: plugin-owned fields are defaulted in `plugin`, while `cache` (default `true`), `cwd`, `fix` and the rest of Stylelint's linter options stay in `stylelint`. `createLinter` spreads only `resolved.stylelint` into `stylelint.lint()`, so no plugin key can leak into Stylelint. `formatter` stays in `plugin`: the plugin formats the filtered results itself and gives Stylelint a no-op formatter.

### Custom overlay

Under `serve` with `customOverlay` enabled, `index.ts` injects the runtime through `transformIndexHtml`, waits for the browser to ping `vite:stylelint:runtime-loaded`, and only then pushes payloads over `vite:stylelint:overlay`.

A payload can arrive before the ping, or before `configureServer` runs. It waits in `pendingPayload`, and the plugin sends it on the ping. In worker mode the worker forwards payloads to the main thread over `parentPort`, and they take the same path.

When `server.hmr` or `server.ws` is disabled, `configResolved` warns once and disables the custom overlay, falling back to terminal output.

The degrade timer starts when an HTML entry is served. If no ping arrives within `OVERLAY_DEGRADE_GRACE_MS` (2000 ms), the runtime could not load. The plugin warns once and stops pushing. A later ping resumes pushes. `closeBundle` and `closeWatcher` clear the timer when the server closes.

### Adding a new plugin option

1. Add the field to `StylelintPluginOptions` / `StylelintPluginUserOptions` in `types.ts`, with a bilingual JSDoc comment matching the existing style.
2. Set its default in `getOptions` (`utils.ts`) under the right group (`plugin` or `stylelint`).
3. If the option affects filtering or the textType decision, extend `filterResults` and add a test in `linter.test.ts`; update both `docs/docs/*/guide/options.md` pages if it is documented.

## Documentation site

The docs site is Rspress. The workspace package is `docs/`:

```tree
docs/
├── rspress.config.ts   # site config: locales, nav, head tags
├── seo.ts              # canonical, Open Graph and JSON-LD head tags
├── docs/               # content root, one directory per locale
│   ├── en/
│   ├── zh/
│   └── public/         # robots.txt, _headers and the Open Graph image
└── tsconfig.json
```

Rspress generates `llms.txt`, `llms-full.txt` and a Markdown file per page during `pnpm docs:build`, which is why the site is readable by agents without a HTML-to-text step. Nav and sidebar come from `_nav.json` and `_meta.json` inside each locale directory. Keep the English and Chinese pages in step: same headings, same commands.

## Committing

- CI runs `pnpm check`, `pnpm build`, the example builds, `pnpm test`, `pnpm typecheck` and `pnpm docs:build` on Node.js 22, 24 and 26 across Linux, macOS and Windows. There is no git hook, so run the same commands locally before pushing. The release workflow runs `pnpm check`, `pnpm typecheck` and `pnpm test` before publishing.
- `pnpm release` (lerna) runs `pnpm fix`, `pnpm typecheck` and `pnpm test` through `preversion`.
- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `refactor:`, `docs:`, `chore:`).
