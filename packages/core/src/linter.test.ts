import { describe, expect, it } from "vitest";
import { STYLELINT_SEVERITY } from "./constants";
import {
  buildOverlayPayload,
  filterResults,
  OverlayManager,
  shouldIgnoreModule,
} from "./linter";
import type {
  OverlayPayload,
  SeverityOptions,
  StylelintLinterResult,
} from "./types";

describe("shouldIgnoreModule", () => {
  const include = () => true;
  const exclude = () => false;

  it("ignores virtual modules", () => {
    // null-byte prefixed (\0-prefixed) modules
    expect(shouldIgnoreModule("\0virtual:foo", include)).toBe(true);
    // virtual: scheme
    expect(shouldIgnoreModule("virtual:foo", include)).toBe(true);
    // no slash (e.g. bare names resolved as virtual)
    expect(shouldIgnoreModule("bare-id", include)).toBe(true);
  });

  it("ignores paths excluded by the filter", () => {
    expect(shouldIgnoreModule("/src/foo.css", exclude)).toBe(true);
  });

  it("keeps .vue/.svelte ?type=style submodules (stylelint lints style blocks)", () => {
    // NOTE: opposite of the ESLint plugin — stylelint wants to lint these.
    expect(shouldIgnoreModule("/src/App.vue?type=style", include)).toBe(false);
    expect(shouldIgnoreModule("/src/Comp.svelte?type=style", include)).toBe(
      false,
    );
  });

  it("ignores .vue/.svelte modules without a ?type=style query", () => {
    expect(shouldIgnoreModule("/src/App.vue", include)).toBe(true);
    expect(shouldIgnoreModule("/src/Comp.svelte", include)).toBe(true);
  });

  it("does not treat a similar query value as a style block", () => {
    expect(shouldIgnoreModule("/src/App.vue?type=stylesheet", include)).toBe(
      true,
    );
    expect(shouldIgnoreModule("/src/App.vue?mytype=style", include)).toBe(true);
    expect(shouldIgnoreModule("/src/App.vue?foo=1&type=style", include)).toBe(
      false,
    );
  });

  it("does not ignore normal .css files", () => {
    expect(shouldIgnoreModule("/src/foo.css", include)).toBe(false);
  });

  it("does not treat Windows backslash paths from getWatchFiles as virtual modules", () => {
    expect(shouldIgnoreModule("C:\\repo\\src\\_partial.scss", include)).toBe(
      false,
    );
    expect(
      shouldIgnoreModule("C:\\repo\\src\\App.vue?type=style", include),
    ).toBe(false);
  });
});

const baseOptions: SeverityOptions = {
  emitError: true,
  emitWarning: true,
  emitErrorAsWarning: false,
  emitWarningAsError: false,
};

// Minimal Warning with the fields filterResults inspects.
const errorWarning = {
  severity: STYLELINT_SEVERITY.ERROR,
  text: "e",
  line: 1,
  column: 1,
  rule: "test/no-error",
} as StylelintLinterResult["results"][number]["warnings"][number];
const warningWarning = {
  severity: STYLELINT_SEVERITY.WARNING,
  text: "w",
  line: 1,
  column: 1,
  rule: "test/no-warn",
} as StylelintLinterResult["results"][number]["warnings"][number];

const makeResult = (
  overrides: Partial<StylelintLinterResult["results"][number]> = {},
) =>
  ({
    source: "/src/foo.css",
    deprecations: [],
    invalidOptionWarnings: [],
    parseErrors: [],
    warnings: [],
    ...overrides,
  }) as StylelintLinterResult["results"][number];

const makeLinterResult = (
  results: StylelintLinterResult["results"],
  errored = false,
) =>
  ({
    cwd: "/",
    results,
    errored,
    report: "",
  }) as StylelintLinterResult;

describe("filterResults", () => {
  it("drops ignored results", () => {
    const linterResult = makeLinterResult([
      makeResult({ ignored: true, warnings: [errorWarning] }),
    ]);
    const { results } = filterResults(linterResult, {
      ...baseOptions,
    } as SeverityOptions);
    expect(results).toHaveLength(0);
  });

  it("filters out error warnings when emitError is false", () => {
    const linterResult = makeLinterResult([
      makeResult({ warnings: [errorWarning] }),
    ]);
    const { results } = filterResults(linterResult, {
      ...baseOptions,
      emitError: false,
    } as SeverityOptions);
    // removing the only warning leaves warnings empty, so the result is dropped
    expect(results).toHaveLength(0);
  });

  it("filters out warning warnings when emitWarning is false", () => {
    const linterResult = makeLinterResult([
      makeResult({ warnings: [warningWarning] }),
    ]);
    const { results } = filterResults(linterResult, {
      ...baseOptions,
      emitWarning: false,
    } as SeverityOptions);
    expect(results).toHaveLength(0);
  });

  it("returns textType 'error' when errored", () => {
    const linterResult = makeLinterResult(
      [makeResult({ warnings: [errorWarning] })],
      true,
    );
    const { textType } = filterResults(
      linterResult,
      baseOptions as SeverityOptions,
    );
    expect(textType).toBe("error");
  });

  it("returns textType 'warning' when emitErrorAsWarning flips errored results", () => {
    const linterResult = makeLinterResult(
      [makeResult({ warnings: [errorWarning] })],
      true,
    );
    const { textType } = filterResults(linterResult, {
      ...baseOptions,
      emitErrorAsWarning: true,
    } as SeverityOptions);
    expect(textType).toBe("warning");
  });

  it("returns textType 'warning' for warning-only results", () => {
    const linterResult = makeLinterResult([
      makeResult({ warnings: [warningWarning] }),
    ]);
    const { textType } = filterResults(
      linterResult,
      baseOptions as SeverityOptions,
    );
    expect(textType).toBe("warning");
  });

  it("returns textType 'error' when emitWarningAsError flips warning results", () => {
    const linterResult = makeLinterResult([
      makeResult({ warnings: [warningWarning] }),
    ]);
    const { textType } = filterResults(linterResult, {
      ...baseOptions,
      emitWarningAsError: true,
    } as SeverityOptions);
    expect(textType).toBe("error");
  });

  it("uses promoted warnings when both severity flips are on", () => {
    const linterResult = makeLinterResult([
      makeResult({ warnings: [errorWarning, warningWarning] }),
    ]);
    const { textType } = filterResults(linterResult, {
      ...baseOptions,
      emitErrorAsWarning: true,
      emitWarningAsError: true,
    });
    expect(textType).toBe("error");
  });

  it("keeps flipped errors as warnings when both flips are on", () => {
    const linterResult = makeLinterResult([
      makeResult({ warnings: [errorWarning] }),
    ]);
    const { textType } = filterResults(linterResult, {
      ...baseOptions,
      emitErrorAsWarning: true,
      emitWarningAsError: true,
    });
    expect(textType).toBe("warning");
  });

  it("does not mutate the linter result", () => {
    const warnings = [errorWarning];
    const results = [makeResult({ warnings })];
    const linterResult = makeLinterResult(results, true);
    filterResults(linterResult, {
      ...baseOptions,
      emitError: false,
    } as SeverityOptions);
    expect(linterResult.errored).toBe(true);
    expect(linterResult.results).toBe(results);
    expect(linterResult.results[0].warnings).toBe(warnings);
  });

  it("keeps parse errors and deprecations", () => {
    const parseError = {
      line: 1,
      column: 1,
      text: "bad",
      stylelintType: "parseError",
    } as unknown as StylelintLinterResult["results"][number]["parseErrors"][number];
    const deprecation: StylelintLinterResult["results"][number]["deprecations"][number] =
      { text: "old" };
    const parseResult = filterResults(
      makeLinterResult([makeResult({ parseErrors: [parseError] })]),
      baseOptions as SeverityOptions,
    );
    expect(parseResult.results).toHaveLength(1);
    expect(parseResult.textType).toBe("error");
    expect(parseResult.errored).toBe(true);

    const deprecationResult = filterResults(
      makeLinterResult([makeResult({ deprecations: [deprecation] })]),
      baseOptions as SeverityOptions,
    );
    expect(deprecationResult.results).toHaveLength(1);
    expect(deprecationResult.textType).toBe("warning");
    expect(deprecationResult.errored).toBe(false);
  });

  it("keeps invalid option warnings and reports them as errors", () => {
    const linterResult = makeLinterResult(
      [
        makeResult({
          invalidOptionWarnings: [{ text: "Unexpected option value" }],
        }),
      ],
      true,
    );
    const { results, textType, errored } = filterResults(linterResult, {
      ...baseOptions,
      emitError: false,
    } as SeverityOptions);
    expect(results).toHaveLength(1);
    expect(results[0].invalidOptionWarnings).toEqual([
      { text: "Unexpected option value" },
    ]);
    expect(textType).toBe("error");
    expect(errored).toBe(true);
  });
});

describe("buildOverlayPayload", () => {
  it("keeps the severity of each message in a mixed batch", () => {
    const results = [
      makeResult({
        source: "/src/a.css",
        warnings: [errorWarning, warningWarning],
      }),
    ];
    const payload = buildOverlayPayload(
      results,
      baseOptions as SeverityOptions,
    );
    expect(
      payload.results[0].messages.map((message) => message.severity),
    ).toEqual(["error", "warning"]);
  });

  it("maps emitErrorAsWarning to warning severity", () => {
    const results = [
      makeResult({ source: "/src/a.css", warnings: [errorWarning] }),
    ];
    const payload = buildOverlayPayload(results, {
      ...baseOptions,
      emitErrorAsWarning: true,
    } as SeverityOptions);
    expect(payload.results[0].messages[0].severity).toBe("warning");
  });

  it("maps emitWarningAsError to error severity", () => {
    const results = [
      makeResult({ source: "/src/a.css", warnings: [warningWarning] }),
    ];
    const payload = buildOverlayPayload(results, {
      ...baseOptions,
      emitWarningAsError: true,
    } as SeverityOptions);
    expect(payload.results[0].messages[0].severity).toBe("error");
  });

  it("preserves source as filePath, and rule/text/line/column on each message", () => {
    const customWarning = {
      severity: STYLELINT_SEVERITY.ERROR,
      text: "Expected no errors",
      line: 12,
      column: 3,
      rule: "test/no-error",
    } as StylelintLinterResult["results"][number]["warnings"][number];
    const results = [
      makeResult({ source: "/src/a.css", warnings: [customWarning] }),
    ];
    const payload = buildOverlayPayload(
      results,
      baseOptions as SeverityOptions,
    );
    const [msg] = payload.results[0].messages;
    expect(msg).toMatchObject({
      line: 12,
      column: 3,
      severity: "error",
      ruleId: "test/no-error",
      message: "Expected no errors",
    });
    expect(payload.results[0].filePath).toBe("/src/a.css");
  });

  it("includes parseErrors, invalidOptionWarnings, and deprecations", () => {
    const parseError = {
      line: 3,
      column: 7,
      text: "Unexpected token",
      stylelintType: "parseError",
    } as unknown as StylelintLinterResult["results"][number]["parseErrors"][number];
    const results = [
      makeResult({
        source: "/src/a.css",
        parseErrors: [parseError],
        invalidOptionWarnings: [{ text: "Unexpected option value" }],
        deprecations: [{ text: "Old rule", reference: "https://example.com" }],
      }),
    ];
    const payload = buildOverlayPayload(results, {
      ...baseOptions,
      emitWarningAsError: true,
    });
    expect(payload.results[0].messages).toEqual([
      {
        line: 3,
        column: 7,
        severity: "error",
        ruleId: "parseError",
        message: "Unexpected token",
      },
      {
        line: 0,
        column: 0,
        severity: "error",
        ruleId: "invalidOption",
        message: "Unexpected option value",
      },
      {
        line: 0,
        column: 0,
        severity: "warning",
        ruleId: "deprecation",
        message: "Old rule (https://example.com)",
      },
    ]);

    const flipped = buildOverlayPayload(results, {
      ...baseOptions,
      emitErrorAsWarning: true,
    });
    expect(
      flipped.results[0].messages.map((message) => message.severity),
    ).toEqual(["warning", "warning", "warning"]);
  });
});

describe("OverlayManager", () => {
  it("accumulates results across files", () => {
    const mgr = new OverlayManager();
    const first = mgr.upsert({
      results: [
        {
          filePath: "/src/a.css",
          messages: [
            {
              line: 1,
              column: 1,
              severity: "error",
              ruleId: "x",
              message: "e",
            },
          ],
        },
      ],
    });
    expect(first?.results).toHaveLength(1);
    const second = mgr.upsert({
      results: [
        {
          filePath: "/src/b.css",
          messages: [
            {
              line: 2,
              column: 1,
              severity: "warning",
              ruleId: "y",
              message: "w",
            },
          ],
        },
      ],
    });
    expect(second?.results).toHaveLength(2);
  });

  it("replaces a file's entry on re-lint", () => {
    const mgr = new OverlayManager();
    mgr.upsert({
      results: [
        {
          filePath: "/src/a.css",
          messages: [
            {
              line: 1,
              column: 1,
              severity: "error",
              ruleId: "x",
              message: "e",
            },
          ],
        },
      ],
    });
    const updated = mgr.upsert({
      results: [
        {
          filePath: "/src/a.css",
          messages: [
            {
              line: 5,
              column: 2,
              severity: "error",
              ruleId: "z",
              message: "new",
            },
          ],
        },
      ],
    });
    expect(updated?.results).toHaveLength(1);
    expect(updated?.results[0].messages[0].message).toBe("new");
  });

  it("drops a file when its messages become empty and returns undefined when all clear", () => {
    const mgr = new OverlayManager();
    mgr.upsert({
      results: [
        {
          filePath: "/src/a.css",
          messages: [
            {
              line: 1,
              column: 1,
              severity: "error",
              ruleId: "x",
              message: "e",
            },
          ],
        },
      ],
    });
    const cleared = mgr.upsert({
      results: [{ filePath: "/src/a.css", messages: [] }],
    });
    expect(cleared).toBeUndefined();
  });

  it("snapshot returns undefined when empty", () => {
    const mgr = new OverlayManager();
    expect(mgr.snapshot()).toBeUndefined();
  });

  it("snapshot returns the accumulated payload", () => {
    const mgr = new OverlayManager();
    mgr.upsert({
      results: [
        {
          filePath: "/src/a.css",
          messages: [
            {
              line: 1,
              column: 1,
              severity: "error",
              ruleId: "x",
              message: "e",
            },
          ],
        },
      ],
    });
    const snap = mgr.snapshot() as OverlayPayload;
    expect(snap.results).toHaveLength(1);
  });

  it("starts from an empty table on a full scan", () => {
    const mgr = new OverlayManager();
    const message = {
      line: 1,
      column: 1,
      severity: "error" as const,
      ruleId: "x",
      message: "e",
    };
    mgr.upsert({
      results: [
        { filePath: "/src/a.css", messages: [message] },
        { filePath: "/src/b.css", messages: [message] },
      ],
    });
    // `/src/b.css` is gone from disk, so a full scan does not report it.
    const next = mgr.upsert(
      { results: [{ filePath: "/src/a.css", messages: [message] }] },
      true,
    );
    expect(next?.results.map((result) => result.filePath)).toEqual([
      "/src/a.css",
    ]);
  });

  it("drops a deleted file and a deleted directory", () => {
    const mgr = new OverlayManager();
    const message = {
      line: 1,
      column: 1,
      severity: "error" as const,
      ruleId: "x",
      message: "e",
    };
    mgr.upsert({
      results: [
        { filePath: "/src/a.css", messages: [message] },
        { filePath: "/src/sub/b.css", messages: [message] },
        { filePath: "/other/c.css", messages: [message] },
      ],
    });
    expect(
      mgr.remove("/src/sub").payload?.results.map((result) => result.filePath),
    ).toEqual(["/src/a.css", "/other/c.css"]);
    expect(
      mgr
        .remove("/src/a.css")
        .payload?.results.map((result) => result.filePath),
    ).toEqual(["/other/c.css"]);
    expect(mgr.remove("/other")).toEqual({
      changed: true,
      payload: undefined,
    });
    expect(mgr.remove("/missing")).toEqual({
      changed: false,
      payload: undefined,
    });
  });

  it("stores a normalized file path", () => {
    const mgr = new OverlayManager();
    const payload = mgr.upsert({
      results: [
        {
          filePath: "/src//a.css",
          messages: [
            {
              line: 1,
              column: 1,
              severity: "error",
              ruleId: "x",
              message: "e",
            },
          ],
        },
      ],
    });
    expect(payload?.results[0].filePath).toBe("/src/a.css");
  });
});
