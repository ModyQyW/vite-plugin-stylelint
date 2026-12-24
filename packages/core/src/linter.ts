import { existsSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import pico from "picocolors";
import { createFilter, normalizePath } from "vite";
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
  StylelintFormatterType,
  StylelintInstance,
  StylelintLinterOptions,
  StylelintLinterResult,
  StylelintPluginOptions,
  TextType,
} from "./types";
import { toRootFilterRegExps } from "./utils";

const WINDOWS_DRIVE_PATH = /^[A-Za-z]:[\\/]/u;

// The linter only needs the logging methods of a Vite PluginContext. Keeping
// this interface minimal lets the serve `buildStart` hook pass a non-throwing
// logger adapter: a real PluginContext throws from `error()` during startup.
export interface LinterContext {
  error: (text: string) => void;
  warn: (text: string) => void;
}

// `context` is a per-call parameter rather than a captured closure because Vite
// runs transform hooks concurrently: a shared context would be overwritten between
// concurrent lints, misrouting emit to the wrong module's PluginContext. Adapters
// pass `this` at call time; the worker omits it (defaults to stdout-only emit).
// `lint` accepts a single id or a batch (the main-thread adapter batches the
// transform id together with its watch files); the worker always sends one id.
export interface Linter {
  /** Drop the shared full-project scan when a matching file changes. */
  invalidate: (id: string) => void;
  lint: (ids: string | string[], context?: LinterContext) => Promise<void>;
  lintAll: (context?: LinterContext) => Promise<void>;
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
  context?: LinterContext;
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
  // Stylelint formats a report that the plugin discards, because the plugin
  // formats the filtered results itself. Give Stylelint a no-op formatter so it
  // does not build that unused report.
  formatter: () => "",
  // Stylelint resolves a `files` glob against `cwd`. Default it to the Vite
  // root, the base of the plugin filter, so both select the same files.
  ...(options.cwd === undefined && root !== undefined ? { cwd: root } : {}),
});

// stylelintPath and formatter can both be runtime-selected specifiers, so a
// static import cannot work here.
const importModule = async (specifier: string) => {
  const module: unknown = await import(specifier);
  return typeof module === "object" && module !== null && "default" in module
    ? module.default
    : module;
};

const loadFormatter = async (
  stylelintInstance: StylelintInstance,
  formatter: string | StylelintFormatter,
  root?: string,
): Promise<StylelintFormatter> => {
  if (typeof formatter === "function") {
    return formatter;
  }
  const formatterNames = Object.keys(stylelintInstance.formatters);
  if (formatterNames.includes(formatter)) {
    // Membership was checked against the built-in names.
    const builtInName = formatter as StylelintFormatterType;
    return await stylelintInstance.formatters[builtInName];
  }
  const formatterPath = isAbsolute(formatter)
    ? formatter
    : resolve(root ?? process.cwd(), formatter);
  if (existsSync(formatterPath)) {
    let formatterExports: unknown;
    try {
      formatterExports = await importModule(pathToFileURL(formatterPath).href);
    } catch (error) {
      throw new Error(`Failed to load the formatter at ${formatterPath}.`, {
        cause: error,
      });
    }
    if (typeof formatterExports !== "function") {
      throw new Error(
        `The formatter at ${formatterPath} does not export a function.`,
      );
    }
    // The typeof check above proves the loaded export is callable.
    const loadedFormatter = formatterExports as StylelintFormatter;
    return loadedFormatter;
  }
  const names = formatterNames.map((name) => `"${name}"`).join(", ");
  throw new Error(
    `Invalid formatter "${formatter}". Use one of ${names} or a function.`,
  );
};

const initializeStylelint = async (
  options: StylelintPluginOptions,
  root?: string,
): Promise<{
  stylelintInstance: StylelintInstance;
  formatter: StylelintFormatter;
}> => {
  const { stylelintPath, formatter } = options;
  const stylelintIsPath =
    isAbsolute(stylelintPath) ||
    stylelintPath.startsWith(".") ||
    stylelintPath.startsWith("/") ||
    stylelintPath.startsWith("\\") ||
    WINDOWS_DRIVE_PATH.test(stylelintPath);
  const stylelintSpecifier = stylelintIsPath
    ? pathToFileURL(
        isAbsolute(stylelintPath)
          ? stylelintPath
          : resolve(root ?? process.cwd(), stylelintPath),
      ).href
    : stylelintPath;
  let stylelintInstance: StylelintInstance;
  try {
    const stylelintExports = await importModule(stylelintSpecifier);
    // Module boundary: Stylelint's public module shape is its export contract.
    stylelintInstance = stylelintExports as StylelintInstance;
  } catch (error) {
    throw new Error(
      "Failed to initialize Stylelint. Have you installed and configured correctly?",
      { cause: error },
    );
  }
  const loadedFormatter = await loadFormatter(
    stylelintInstance,
    formatter,
    root,
  );
  return { stylelintInstance, formatter: loadedFormatter };
};

// https://github.com/vitejs/vite/blob/main/packages/vite/src/node/plugins/importMetaGlob.ts
// https://vite.dev/guide/api-plugin#virtual-modules-convention
const isVirtualModule = (id: string) =>
  id.startsWith("virtual:") || id[0] === "\0" || !id.includes("/");

const getFilePath = (id: string) => normalizePath(id).split("?")[0];

const hasStyleTypeQuery = (id: string) => {
  const queryIndex = id.indexOf("?");
  if (queryIndex === -1) {
    return false;
  }
  const [query] = id.slice(queryIndex + 1).split("#");
  return query.split("&").some((param) => {
    const equalsIndex = param.indexOf("=");
    return (
      equalsIndex !== -1 &&
      param.slice(0, equalsIndex) === "type" &&
      param.slice(equalsIndex + 1) === "style"
    );
  });
};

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
    return !hasStyleTypeQuery(id);
  }
  return false;
};

const colorize = (text: string, textType: TextType) =>
  pico[COLOR_MAPPING[textType]](text);

const log = (text: string, textType: TextType, context?: LinterContext) => {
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

interface FilteredResults {
  errored: boolean;
  results: StylelintLinterResult["results"];
  textType: TextType;
}

// Pure result-filtering pipeline. Drops ignored results, applies
// emitError/emitWarning filters, keeps configuration problems (invalid options,
// parse errors, deprecations), and derives the severity channel. Does not mutate
// its input. Exported for testing.
export const filterResults = (
  linterResult: StylelintLinterResult,
  options: StylelintPluginOptions,
): FilteredResults => {
  let results = linterResult.results.filter((item) => !item.ignored);
  if (!options.emitError) {
    results = results.map((item) => ({
      ...item,
      warnings: item.warnings.filter(
        (warning) => warning.severity !== STYLELINT_SEVERITY.ERROR,
      ),
    }));
  }
  if (!options.emitWarning) {
    results = results.map((item) => ({
      ...item,
      warnings: item.warnings.filter(
        (warning) => warning.severity !== STYLELINT_SEVERITY.WARNING,
      ),
    }));
  }
  const kept: StylelintLinterResult["results"] = [];
  let errored = false;
  for (const item of results) {
    const hasConfigProblem =
      item.invalidOptionWarnings.length > 0 || item.parseErrors.length > 0;
    const keep =
      item.warnings.length > 0 ||
      hasConfigProblem ||
      item.deprecations.length > 0;
    if (!keep) {
      continue;
    }
    kept.push(item);
    if (
      hasConfigProblem ||
      item.warnings.some(
        (warning) => warning.severity === STYLELINT_SEVERITY.ERROR,
      )
    ) {
      errored = true;
    }
  }
  return { results: kept, textType: deriveTextType(errored, options), errored };
};

// Severity channel for emission, derived from whether any error remains after
// filtering and the emit-as-* flip options. Kept as a named helper so the
// branches stay flat (Biome forbids nested ternaries).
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
  filtered: FilteredResults,
  linterResult: StylelintLinterResult,
  formatter: StylelintFormatter,
  context: LinterContext | undefined,
  emit: EmitFn | undefined,
) => {
  const { results, textType, errored } = filtered;
  const formattedText = formatter(results, {
    ...linterResult,
    results,
    errored,
  });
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
        this.files.set(filePath, { ...result, filePath });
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
  const ready = initializeStylelint(options, root).then((initialized) => {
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
    context?: LinterContext,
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
    const filtered = filterResults(linterResult, options);
    const { results } = filtered;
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
    return report(filtered, linterResult, formatter, context, adapters?.emit);
  };

  // With `lintDirtyOnly` off, every transform needs the same full-project scan.
  // Run it once per build and share it until a matching file changes.
  let lintAllPromise: Promise<void> | undefined;
  const lintAll = (context?: LinterContext) => {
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
