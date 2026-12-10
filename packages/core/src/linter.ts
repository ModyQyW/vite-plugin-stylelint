import { isAbsolute, resolve } from "node:path";
import { createFilter, normalizePath } from "@rollup/pluginutils";
import pico from "picocolors";
import type * as Vite from "vite";
import {
  COLOR_MAPPING,
  PLUGIN_NAME,
  PLUGIN_OPTION_KEYS,
  STYLELINT_SEVERITY,
} from "./constants";
import type {
  Filter,
  FilterPattern,
  OverlayPayload,
  StylelintFormatter,
  StylelintInstance,
  StylelintLinterOptions,
  StylelintLinterResult,
  StylelintPluginOptions,
  TextType,
} from "./types";
import { toRootFilterRegExps } from "./utils";

// `context` is a per-call parameter rather than a captured closure because Vite
// runs transform hooks concurrently: a shared context would be overwritten between
// concurrent lints, misrouting emit to the wrong module's PluginContext. Adapters
// pass `this` at call time; the worker omits it (defaults to stdout-only emit).
// `lint` accepts a single id or a batch (the main-thread adapter batches the
// transform id together with its watch files); the worker always sends one id.
export interface Linter {
  /** Drop the shared full-project scan when a matching file changes. */
  invalidate: (id: string) => void;
  lint: (
    ids: string | string[],
    context?: Vite.Rolldown.PluginContext,
  ) => Promise<void>;
  lintAll: (context?: Vite.Rolldown.PluginContext) => Promise<void>;
  /** Drop the overlay entry of a deleted file, or of a deleted directory. */
  remove: (id: string) => void;
}

/**
 * Adapter the linter calls to emit a formatted lint message. Kept as a callback
 * (not imported) so the linter stays free of Vite server dependencies and remains
 * unit-testable. When absent, the legacy `log()` path (context.error/warn or
 * console.log) is used.
 */
export type EmitFn = (params: {
  formattedText: string;
  textType: TextType;
  // Present in non-worker serve/build paths; absent in worker (stdout-only).
  context?: Vite.Rolldown.PluginContext;
}) => void;

/**
 * Sink for the structured overlay payload. Called with `undefined` to clear.
 * Only wired when the custom overlay is enabled; otherwise never called.
 */
export type OverlayPayloadSink = (payload: OverlayPayload | undefined) => void;

export interface LinterAdapters {
  emit?: EmitFn;
  /**
   * Sink for a Stylelint start failure. Without it, the rejection stays
   * unhandled until the first lint and can stop the process.
   */
  onError?: (error: unknown) => void;
  onOverlayPayload?: OverlayPayloadSink;
}

// Any key NOT in PLUGIN_OPTION_KEYS is forwarded to stylelint.lint(). Real
// stylelint options (cache, cacheLocation, fix, ...) stay in the spread.
const getStylelintLinterOptions = (
  options: StylelintPluginOptions,
  root?: string,
): StylelintLinterOptions => ({
  ...Object.fromEntries(
    Object.entries(options).filter(
      ([key]) =>
        !PLUGIN_OPTION_KEYS.includes(
          key as (typeof PLUGIN_OPTION_KEYS)[number],
        ),
    ),
  ),
  allowEmptyInput: true,
  // Stylelint resolves a `files` glob against `cwd`. Default it to the Vite
  // root, the base of the plugin filter, so both select the same files.
  ...(options.cwd === undefined && root !== undefined ? { cwd: root } : {}),
});

const initializeStylelint = async (options: StylelintPluginOptions) => {
  const { stylelintPath, formatter } = options;
  try {
    const module = await import(stylelintPath);
    const stylelintInstance = (module?.default ?? module) as StylelintInstance;
    const loadedFormatter: StylelintFormatter =
      typeof formatter === "string"
        ? await stylelintInstance.formatters[formatter]
        : formatter;
    // use as here to avoid typescript error
    // src/utils.ts(58,14): error TS2742: The inferred type of 'initializeStylelint' cannot be named without a reference to '.pnpm/postcss@8.4.27/node_modules/postcss'. This is likely not portable. A type annotation is necessary.
    return { stylelintInstance, formatter: loadedFormatter } as {
      stylelintInstance: StylelintInstance;
      formatter: StylelintFormatter;
    };
  } catch (error) {
    throw new Error(
      "Failed to initialize Stylelint. Have you installed and configured correctly?",
      { cause: error },
    );
  }
};

// https://github.com/vitejs/vite/blob/main/packages/vite/src/node/plugins/importMetaGlob.ts
// https://vitejs.dev/guide/api-plugin.html#virtual-modules-convention
const isVirtualModule = (id: string) =>
  id.startsWith("virtual:") || id[0] === "\0" || !id.includes("/");

const getFilePath = (id: string) => normalizePath(id).split("?")[0];

// Unlike ESLint's variant, stylelint wants to lint the `<style>` blocks of
// `.vue`/`.svelte` modules, so those modules are KEPT when they carry a
// `?type=style` query and dropped otherwise.
export const shouldIgnoreModule = (id: string, filter: Filter) => {
  if (isVirtualModule(id)) {
    return true;
  }
  if (!filter(id)) {
    return true;
  }
  // `x.vue?type=style` / `y.svelte?type=style` carry the style block itself.
  const filePath = getFilePath(id);
  if ([".vue", ".svelte"].some((extname) => filePath.endsWith(extname))) {
    return !(id.includes("?") && id.includes("type=style"));
  }
  return false;
};

const colorize = (text: string, textType: TextType) =>
  pico[COLOR_MAPPING[textType]](text);

const log = (
  text: string,
  textType: TextType,
  context?: Vite.Rolldown.PluginContext,
) => {
  console.log("");
  if (context) {
    if (textType === "error") {
      context.error(text);
    } else if (textType === "warning") {
      context.warn(text);
    }
  } else {
    console.log(`${text}  Plugin: ${colorize(PLUGIN_NAME, "plugin")}\r\n`);
  }
};

// Pure result-filtering pipeline. Drops ignored results, applies
// emitError/emitWarning filters, and derives the textType (severity channel) for
// emission from the top-level `errored` flag. Exported for testing.
export const filterResults = (
  linterResult: StylelintLinterResult,
  options: StylelintPluginOptions,
): { results: StylelintLinterResult["results"]; textType: TextType } => {
  let results = linterResult.results.filter((item) => !item.ignored);
  if (!options.emitError) {
    results = results.map((item) => ({
      ...item,
      warnings: item.warnings.filter(
        (warning) => warning.severity !== STYLELINT_SEVERITY.ERROR,
      ),
    }));
    linterResult.errored = false;
  }
  if (!options.emitWarning) {
    results = results.map((item) => ({
      ...item,
      warnings: item.warnings.filter(
        (warning) => warning.severity !== STYLELINT_SEVERITY.WARNING,
      ),
    }));
  }
  results = results.filter((item) => item.warnings.length > 0);
  return { results, textType: deriveTextType(linterResult.errored, options) };
};

// Severity channel for emission, derived from the top-level `errored` flag and
// the emit-as-* flip options. Kept as a named helper so the branches stay flat
// (Biome forbids nested ternaries).
const deriveTextType = (
  errored: boolean,
  options: StylelintPluginOptions,
): TextType => {
  if (errored) {
    return options.emitErrorAsWarning ? "warning" : "error";
  }
  return options.emitWarningAsError ? "error" : "warning";
};

// Format filtered results and emit them through the adapter, or through
// `log` (context.error/warn, or console) when no adapter is wired.
const report = (
  results: StylelintLinterResult["results"],
  linterResult: StylelintLinterResult,
  formatter: StylelintFormatter,
  textType: TextType,
  context: Vite.Rolldown.PluginContext | undefined,
  emit: EmitFn | undefined,
) => {
  linterResult.results = results;
  const formattedText = formatter(results, linterResult);
  if (emit) {
    emit({ formattedText, textType, context });
  } else {
    log(formattedText, textType, context);
  }
};

/**
 * Build a structured overlay payload from filtered results.
 *
 * Each message keeps its own severity, mapped through `emitErrorAsWarning` and
 * `emitWarningAsError` so the overlay matches the terminal. Each result keeps
 * only the fields the runtime renders.
 * Field mapping adapts Stylelint's shape to the wire-stable OverlayPayload:
 * `source` → `filePath`, `warning.rule` → `ruleId`, `warning.text` → `message`.
 *
 * Exported for testing.
 */
export const buildOverlayPayload = (
  results: StylelintLinterResult["results"],
  options: StylelintPluginOptions,
): OverlayPayload => {
  const errorSeverity = options.emitErrorAsWarning ? "warning" : "error";
  const warningSeverity = options.emitWarningAsError ? "error" : "warning";
  return {
    results: results.map((result) => ({
      filePath: result.source ?? "",
      messages: result.warnings.map((warning) => ({
        line: warning.line,
        column: warning.column,
        severity:
          warning.severity === STYLELINT_SEVERITY.ERROR
            ? errorSeverity
            : warningSeverity,
        ruleId: warning.rule,
        message: warning.text,
      })),
    })),
  };
};

/**
 * Accumulates per-file overlay payloads so the panel shows all current problems
 * across the project, not just the last-linted file. Files with no remaining
 * messages are dropped; once empty, `snapshot` returns `undefined` so the caller
 * can clear the overlay.
 */
export class OverlayManager {
  private readonly files = new Map<string, OverlayPayload["results"][number]>();

  /**
   * Store the messages of this scan. A full scan starts from an empty table, so
   * the entry of a file that is no longer on disk also goes away.
   */
  upsert(payload: OverlayPayload, full = false): OverlayPayload | undefined {
    if (full) {
      this.files.clear();
    }
    for (const result of payload.results) {
      const filePath = normalizePath(result.filePath);
      if (result.messages.length === 0) {
        this.files.delete(filePath);
      } else {
        this.files.set(filePath, result);
      }
    }
    return this.snapshot();
  }

  /**
   * Drop the entry of a deleted file. A prefix match also drops every entry
   * below a deleted directory.
   */
  remove(target: string): OverlayPayload | undefined {
    const path = normalizePath(target);
    const prefix = `${path}/`;
    for (const key of this.files.keys()) {
      if (key === path || key.startsWith(prefix)) {
        this.files.delete(key);
      }
    }
    return this.snapshot();
  }

  snapshot(): OverlayPayload | undefined {
    if (this.files.size === 0) {
      return;
    }
    return { results: [...this.files.values()] };
  }
}

export function createLinter(
  options: StylelintPluginOptions,
  adapters?: LinterAdapters,
  root?: string,
): Linter {
  // The hook filter uses the same expressions, so both accept the same modules,
  // with or without a query. Without a root, patterns resolve against
  // `process.cwd()`.
  const filterBase = root ?? process.cwd();
  const filter = createFilter(
    toRootFilterRegExps(options.include, filterBase),
    toRootFilterRegExps(options.exclude, filterBase),
  );
  // Stylelint writes fixes inside `lint()`, so filtering its results afterwards
  // is too late. A negated glob keeps an excluded file out of the scan, the
  // report and the fix.
  const toScanPattern = (pattern: string) =>
    options.cwd === undefined || root === undefined || isAbsolute(pattern)
      ? pattern
      : normalizePath(resolve(root, pattern));
  const fullScanFiles = [
    ...[options.include].flat().map(toScanPattern),
    ...[options.exclude].flat().map((pattern) => `!${toScanPattern(pattern)}`),
  ];
  const stylelintOptions = getStylelintLinterOptions(options, root);
  let stylelintInstance: StylelintInstance;
  let formatter: StylelintFormatter;

  // Eager initialization: triggered at construction, awaited before each lint.
  const ready = initializeStylelint(options).then((initialized) => {
    ({ stylelintInstance, formatter } = initialized);
  });
  // Handle the rejection from the start. `ready` stays rejected for the lints
  // that await it, so the caller still gets the error.
  ready.catch((error) => {
    if (adapters?.onError) {
      adapters.onError(error);
    } else {
      console.error(error);
    }
  });

  // Only allocated when an overlay sink is wired; otherwise overlay bookkeeping
  // is skipped entirely, preserving the non-overlay code path unchanged.
  const overlayManager = adapters?.onOverlayPayload
    ? new OverlayManager()
    : undefined;

  const lintFiles = async (
    files: FilterPattern,
    context?: Vite.Rolldown.PluginContext,
    full = false,
  ) => {
    await ready;
    const linterResult = await stylelintInstance.lint({
      ...stylelintOptions,
      files,
    });
    // A file scan with no result changes nothing. A full scan with no result
    // continues, because it must clear the overlay table.
    if (!linterResult || (linterResult.results.length === 0 && !full)) {
      return;
    }
    const { results, textType } = filterResults(linterResult, options);
    // Update the overlay for every file in this scan. A file that no longer
    // reports must lose its old entry, even when another file still reports.
    // A full scan replaces the table, so the entry of a deleted file goes away.
    if (overlayManager && adapters?.onOverlayPayload) {
      const visible = new Set(results.map((result) => result.source));
      adapters.onOverlayPayload(
        overlayManager.upsert(
          {
            results: [
              ...buildOverlayPayload(results, options).results,
              ...linterResult.results
                .filter((result) => !visible.has(result.source))
                .map((result) => ({
                  filePath: result.source ?? "",
                  messages: [],
                })),
            ],
          },
          full,
        ),
      );
    }
    // No problem left in these files: nothing to report.
    if (results.length === 0) {
      return;
    }
    return report(
      results,
      linterResult,
      formatter,
      textType,
      context,
      adapters?.emit,
    );
  };

  // With `lintDirtyOnly` off, every transform needs the same full-project scan.
  // Run it once per build and share it until a matching file changes.
  let lintAllPromise: Promise<void> | undefined;
  const lintAll = (context?: Vite.Rolldown.PluginContext) => {
    if (options.lintDirtyOnly) {
      return lintFiles(fullScanFiles, context, true);
    }
    lintAllPromise ??= lintFiles(fullScanFiles, context, true);
    return lintAllPromise;
  };

  return {
    invalidate: (id) => {
      if (filter(id)) {
        lintAllPromise = undefined;
      }
    },
    lint: async (ids, context) => {
      await ready;
      const idList = Array.isArray(ids) ? ids : [ids];
      // Collect the non-ignored ids, then run one lintFiles pass over them.
      if (options.lintDirtyOnly) {
        const filePaths = idList
          .filter((id) => !shouldIgnoreModule(id, filter))
          .map((id) => getFilePath(id));
        if (filePaths.length === 0) {
          return;
        }
        return lintFiles(filePaths, context);
      }
      // lintDirtyOnly off: share the full-project scan, but only if at least
      // one id survives the filter.
      if (!idList.some((id) => !shouldIgnoreModule(id, filter))) {
        return;
      }
      return lintAll(context);
    },
    lintAll,
    remove: (id) => {
      if (!(overlayManager && adapters?.onOverlayPayload)) {
        return;
      }
      adapters.onOverlayPayload(overlayManager.remove(id));
    },
  };
}
