import { existsSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import pico from "picocolors";
import { createFilter, normalizePath } from "vite";
import { createBatchScheduler } from "./batch-scheduler";
import {
  COLOR_MAPPING,
  LINT_BATCH_WINDOW_MS,
  PLUGIN_NAME,
  STYLELINT_SEVERITY,
} from "./constants";
import type {
  Filter,
  FilterPattern,
  OverlayPayload,
  PluginOptions,
  ResolvedOptions,
  SeverityOptions,
  StylelintFormatter,
  StylelintFormatterType,
  StylelintInstance,
  StylelintLinterOptions,
  StylelintLinterResult,
  TextType,
} from "./types";
import { normalizePatterns, toRootFilterRegExps } from "./utils";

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
// `lint` accepts a single id or a batch (the transform id together with its
// watch files); concurrent calls are coalesced into one Stylelint call.
export interface Linter {
  /** Drop the shared full-project scan when a matching file changes. */
  invalidate: (id: string) => void;
  lint: (ids: string | string[], context?: LinterContext) => Promise<void>;
  lintAll: (context?: LinterContext) => Promise<void>;
  lintMany: (ids: string[]) => Promise<void>;
  /** Drop the overlay entry and scan cache of a deleted file or directory. */
  remove: (id: string) => void;
  /** Forget scan caches at the start of a new build. */
  reset: () => void;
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
  const { formatters } = stylelintInstance;
  const formatterNames = Object.keys(formatters);
  if (formatterNames.includes(formatter)) {
    // Membership was checked against the built-in names.
    const builtInName = formatter as StylelintFormatterType;
    return await formatters[builtInName];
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
  plugin: PluginOptions,
  root?: string,
): Promise<{
  stylelintInstance: StylelintInstance;
  formatter: StylelintFormatter;
}> => {
  const { stylelintPath, formatter } = plugin;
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
  id.startsWith("virtual:") ||
  id[0] === "\0" ||
  !(id.includes("/") || id.includes("\\"));

const getFilePath = (id: string) => normalizePath(id).split("?")[0];

const matchesPath = (key: string, path: string) =>
  key === path || key.startsWith(`${path}/`);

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
  options: SeverityOptions,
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
  let hasEffectiveError = false;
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
    const hasError =
      hasConfigProblem ||
      item.warnings.some(
        (warning) => warning.severity === STYLELINT_SEVERITY.ERROR,
      );
    const hasWarning = item.warnings.some(
      (warning) => warning.severity === STYLELINT_SEVERITY.WARNING,
    );
    if (hasError) {
      errored = true;
    }
    // An error stays an error unless flipped; a warning becomes an error when
    // emitWarningAsError is on. Both flips can be active at once.
    if (
      (hasError && !options.emitErrorAsWarning) ||
      (hasWarning && options.emitWarningAsError)
    ) {
      hasEffectiveError = true;
    }
  }
  return {
    results: kept,
    textType: hasEffectiveError ? "error" : "warning",
    errored,
  };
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
  options: SeverityOptions,
): OverlayPayload => {
  const errorSeverity: "error" | "warning" = options.emitErrorAsWarning
    ? "warning"
    : "error";
  const warningSeverity: "error" | "warning" = options.emitWarningAsError
    ? "error"
    : "warning";
  return {
    results: results.map((result) => ({
      filePath: result.source ?? "",
      messages: [
        ...result.warnings.map((warning) => ({
          line: warning.line,
          column: warning.column,
          severity:
            warning.severity === STYLELINT_SEVERITY.ERROR
              ? errorSeverity
              : warningSeverity,
          ruleId: warning.rule,
          message: warning.text,
        })),
        ...result.parseErrors.map((error) => ({
          line: error.line ?? 0,
          column: error.column ?? 0,
          severity: errorSeverity,
          ruleId: "parseError",
          message: error.text,
        })),
        ...result.invalidOptionWarnings.map((warning) => ({
          line: 0,
          column: 0,
          severity: errorSeverity,
          ruleId: "invalidOption",
          message: warning.text,
        })),
        ...result.deprecations.map((deprecation) => ({
          line: 0,
          column: 0,
          severity: "warning" as const,
          ruleId: "deprecation",
          message: deprecation.reference
            ? `${deprecation.text} (${deprecation.reference})`
            : deprecation.text,
        })),
      ],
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
   * below a deleted directory. `changed` tells the caller whether it must push
   * the new payload.
   */
  remove(target: string): {
    changed: boolean;
    payload: OverlayPayload | undefined;
  } {
    const path = normalizePath(target);
    let changed = false;
    for (const key of this.files.keys()) {
      if (matchesPath(key, path)) {
        this.files.delete(key);
        changed = true;
      }
    }
    return { changed, payload: changed ? this.snapshot() : undefined };
  }

  snapshot(): OverlayPayload | undefined {
    if (this.files.size === 0) {
      return;
    }
    return { results: [...this.files.values()] };
  }
}

export function createLinter(
  resolved: ResolvedOptions,
  adapters?: LinterAdapters,
  root?: string,
): Linter {
  const { plugin, stylelint } = resolved;
  const includePatterns = normalizePatterns(plugin.include);
  const excludePatterns = normalizePatterns(plugin.exclude);
  if (includePatterns.length === 0) {
    const noop = async () => {
      // No files can match, so there is nothing to do.
    };
    return {
      invalidate: noop,
      lint: noop,
      lintAll: noop,
      lintMany: noop,
      remove: noop,
      reset: noop,
    };
  }
  // The hook filter uses the same expressions, so both accept the same modules,
  // with or without a query. Without a root, patterns resolve against
  // `process.cwd()`.
  const filterBase = root ?? process.cwd();
  const filter = createFilter(
    toRootFilterRegExps(includePatterns, filterBase),
    toRootFilterRegExps(excludePatterns, filterBase),
  );
  // Stylelint writes fixes inside `lint()`, so filtering its results afterwards
  // is too late. A negated glob keeps an excluded file out of the scan, the
  // report and the fix.
  const toScanPattern = (pattern: string) =>
    stylelint.cwd === undefined ||
    root === undefined ||
    isAbsolute(pattern) ||
    pattern.startsWith("**")
      ? pattern
      : normalizePath(resolve(root, pattern));
  const fullScanFiles = [
    ...includePatterns.map(toScanPattern),
    ...excludePatterns.map((pattern) => `!${toScanPattern(pattern)}`),
  ];
  const stylelintOptions: StylelintLinterOptions = {
    ...stylelint,
    allowEmptyInput: true,
    // Stylelint formats a report that the plugin discards, because the plugin
    // formats the filtered results itself. Give Stylelint a no-op formatter so
    // it does not build that unused report.
    formatter: () => "",
    // Stylelint resolves a `files` glob against `cwd`. Default it to the Vite
    // root, the base of the plugin filter, so both select the same files.
    ...(stylelint.cwd === undefined && root !== undefined ? { cwd: root } : {}),
  };
  let stylelintInstance: StylelintInstance;
  let formatter: StylelintFormatter;

  // Eager initialization: triggered at construction, awaited before each lint.
  const ready = initializeStylelint(plugin, root).then((initialized) => {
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

  // Track files that the current scan already reported.
  // A full scan replaces this set. A file change removes matching entries.
  // `scanEpoch` and `changeSeq` drop results from scans invalidated mid-flight.
  const scannedFiles = new Set<string>();
  let scanEpoch = 0;
  let changeSeq = 0;
  let activeScans = 0;
  const staleTargets = new Map<string, number>();

  const markStale = (id: string) => {
    if (activeScans === 0) {
      return;
    }
    changeSeq += 1;
    const [target = ""] = normalizePath(id).split("?");
    if (target) {
      staleTargets.set(target, changeSeq);
    }
  };

  const isPendingLint = (id: string) =>
    !(
      shouldIgnoreModule(id, filter) ||
      scannedFiles.has(normalizePath(getFilePath(id)))
    );

  const forgetScannedPath = (target: string) => {
    if (scannedFiles.size === 0) {
      return;
    }
    const [path = ""] = normalizePath(target).split("?");
    for (const key of scannedFiles) {
      if (matchesPath(key, path)) {
        scannedFiles.delete(key);
      }
    }
  };

  const rememberScanned = (
    results: StylelintLinterResult["results"],
    full: boolean,
  ) => {
    if (full) {
      scannedFiles.clear();
    }
    for (const result of results) {
      if (result.source) {
        scannedFiles.add(normalizePath(result.source));
      }
    }
  };

  const pushOverlay = (
    linterResult: StylelintLinterResult,
    results: StylelintLinterResult["results"],
    full: boolean,
  ) => {
    if (!(overlayManager && adapters?.onOverlayPayload)) {
      return;
    }
    // Update the overlay for every file in this scan. A file that no longer
    // reports must lose its old entry, even when another file still reports.
    // A full scan replaces the table, so the entry of a deleted file goes away.
    const visible = new Set(results.map((result) => result.source));
    adapters.onOverlayPayload(
      overlayManager.upsert(
        {
          results: [
            ...buildOverlayPayload(results, plugin).results,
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
  };

  const reportBatchResults = (
    linterResult: StylelintLinterResult,
    contextsByFile: Map<string, LinterContext | undefined>,
  ): Map<string, unknown> => {
    const errorsByFile = new Map<string, unknown>();
    for (const result of linterResult.results) {
      const single = filterResults(
        { ...linterResult, results: [result] },
        plugin,
      );
      if (single.results.length === 0) {
        continue;
      }
      const fileKey = normalizePath(result.source ?? "");
      try {
        report(
          single,
          linterResult,
          formatter,
          contextsByFile.get(fileKey),
          adapters?.emit,
        );
      } catch (error) {
        errorsByFile.set(fileKey, error);
      }
    }
    return errorsByFile;
  };

  const lintFiles = async (
    files: FilterPattern,
    context?: LinterContext,
    full = false,
    contextsByFile?: Map<string, LinterContext | undefined>,
  ): Promise<Map<string, unknown> | undefined> => {
    const patterns = normalizePatterns(files);
    if (patterns.length === 0) {
      return;
    }
    const startEpoch = scanEpoch;
    const startSeq = changeSeq;
    activeScans += 1;
    try {
      await ready;
      const linterResult = await stylelintInstance.lint({
        ...stylelintOptions,
        files: patterns,
      });
      if (scanEpoch !== startEpoch || !linterResult) {
        return;
      }
      const isStaleDuringScan = (filePath: string) => {
        if (changeSeq === startSeq) {
          return false;
        }
        for (const [target, seq] of staleTargets) {
          if (seq > startSeq && matchesPath(filePath, target)) {
            return true;
          }
        }
        return false;
      };
      const freshResults = linterResult.results.filter(
        (result) => !isStaleDuringScan(normalizePath(result.source ?? "")),
      );
      const applyFull = full && changeSeq === startSeq;
      // Stop early for an empty file scan.
      // Continue for an empty full scan so it clears the overlay table and scan cache.
      if (freshResults.length === 0 && !applyFull) {
        return;
      }
      const freshLinterResult: StylelintLinterResult = {
        ...linterResult,
        results: freshResults,
      };
      const filtered = filterResults(freshLinterResult, plugin);
      const { results } = filtered;
      pushOverlay(freshLinterResult, results, applyFull);
      // No problem left in these files: nothing to report.
      if (results.length === 0) {
        rememberScanned(freshResults, applyFull);
        return;
      }
      if (contextsByFile) {
        // Report each file in a concurrent transform batch through its requesting PluginContext.
        // Catch per-file errors so one failure does not drop other files' reports.
        const errorsByFile = reportBatchResults(
          freshLinterResult,
          contextsByFile,
        );
        rememberScanned(
          freshResults.filter(
            (result) => !errorsByFile.has(normalizePath(result.source ?? "")),
          ),
          applyFull,
        );
        return errorsByFile;
      }
      report(filtered, freshLinterResult, formatter, context, adapters?.emit);
      rememberScanned(freshResults, applyFull);
    } finally {
      activeScans -= 1;
      if (activeScans === 0) {
        staleTargets.clear();
      }
    }
  };

  // With `lintDirtyOnly` off, every transform needs the same full-project scan.
  // Run it once per build and share it until a matching file changes. Clear a
  // rejected scan so the next request can retry after the user fixes config.
  let lintAllPromise: Promise<void> | undefined;
  const lintAll = (context?: LinterContext): Promise<void> => {
    if (plugin.lintDirtyOnly) {
      return lintFiles(fullScanFiles, context, true).then(() => undefined);
    }
    if (!lintAllPromise) {
      const pending = lintFiles(fullScanFiles, context, true)
        .then(() => undefined)
        .catch((error) => {
          if (lintAllPromise === pending) {
            lintAllPromise = undefined;
          }
          throw error;
        });
      lintAllPromise = pending;
    }
    return lintAllPromise;
  };

  const lintMany = async (ids: string[]) => {
    const candidates = ids.filter(isPendingLint);
    if (candidates.length === 0) {
      return;
    }
    await ready;
    if (!plugin.lintDirtyOnly) {
      await lintAll();
      return;
    }
    const files = [
      ...new Set(candidates.map((id) => normalizePath(getFilePath(id)))),
    ];
    if (files.length === 0) {
      return;
    }
    await lintFiles(files, undefined, false);
  };

  interface PendingLintCall {
    context?: LinterContext;
    ids: string[];
    reject: (error: unknown) => void;
    resolve: () => void;
  }
  const pendingLints: PendingLintCall[] = [];

  const settleBatchCall = (
    call: PendingLintCall,
    filePaths: string[],
    errorsByFile: Map<string, unknown> | undefined,
  ) => {
    const failedPath = errorsByFile
      ? filePaths.find((filePath) => errorsByFile.has(filePath))
      : undefined;
    if (failedPath !== undefined && errorsByFile) {
      call.reject(errorsByFile.get(failedPath));
      return;
    }
    call.resolve();
  };

  const flushPendingLints = () => {
    if (pendingLints.length === 0) {
      return;
    }
    const calls = pendingLints.splice(0);
    const active: Array<{ call: PendingLintCall; filePaths: string[] }> = [];
    const files: string[] = [];
    const contextsByFile = new Map<string, LinterContext | undefined>();
    for (const call of calls) {
      const pendingIds = call.ids.filter(isPendingLint);
      if (pendingIds.length === 0) {
        call.resolve();
        continue;
      }
      const filePaths: string[] = [];
      for (const id of pendingIds) {
        const filePath = normalizePath(getFilePath(id));
        filePaths.push(filePath);
        if (!contextsByFile.has(filePath)) {
          contextsByFile.set(filePath, call.context);
          files.push(filePath);
        }
      }
      active.push({ call, filePaths });
    }
    if (files.length === 0) {
      return;
    }
    void lintFiles(files, undefined, false, contextsByFile).then(
      (errorsByFile) => {
        for (const { call, filePaths } of active) {
          settleBatchCall(call, filePaths, errorsByFile);
        }
      },
      (error) => {
        for (const { call } of active) {
          call.reject(error);
        }
      },
    );
  };
  const lintBatchScheduler = createBatchScheduler(
    LINT_BATCH_WINDOW_MS,
    flushPendingLints,
  );

  return {
    invalidate: (id) => {
      markStale(id);
      forgetScannedPath(id);
      if (filter(normalizePath(id))) {
        lintAllPromise = undefined;
      }
    },
    lint: (ids, context) => {
      const idList = Array.isArray(ids) ? ids : [ids];
      const pendingIds = idList.filter(isPendingLint);
      if (pendingIds.length === 0) {
        return Promise.resolve();
      }
      if (!plugin.lintDirtyOnly) {
        return (async () => {
          await ready;
          await lintAll(context);
        })();
      }
      return new Promise<void>((resolveLint, rejectLint) => {
        pendingLints.push({
          ids: pendingIds,
          context,
          resolve: resolveLint,
          reject: rejectLint,
        });
        lintBatchScheduler.schedule();
      });
    },
    lintAll,
    lintMany,
    remove: (id) => {
      markStale(id);
      forgetScannedPath(id);
      lintAllPromise = undefined;
      if (!(overlayManager && adapters?.onOverlayPayload)) {
        return;
      }
      const removed = overlayManager.remove(id);
      if (removed.changed) {
        adapters.onOverlayPayload(removed.payload);
      }
    },
    reset: () => {
      scanEpoch += 1;
      lintAllPromise = undefined;
      scannedFiles.clear();
    },
  };
}
