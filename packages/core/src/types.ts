import type * as Stylelint from "stylelint";
import type stylelint from "stylelint";
import type { SerializedError } from "./serialized-error";

export type FilterPattern = string | string[];
export type Filter = (id: string) => boolean;

export type StylelintLinterOptions = Partial<Stylelint.LinterOptions>;
export type StylelintInstance = typeof stylelint;
export type StylelintFormatter = Exclude<
  StylelintLinterOptions["formatter"],
  string | undefined
>;
export type StylelintFormatterType = Exclude<
  StylelintLinterOptions["formatter"],
  StylelintFormatter | undefined
>;
export type StylelintLinterResult = Stylelint.LinterResult;

export interface StylelintPluginOptions
  extends Omit<StylelintLinterOptions, "formatter"> {
  /**
   * Run Stylelint under `build`. See [Command Line Interface](https://vite.dev/guide/#command-line-interface).
   *
   * 在 `build` 下运行 Stylelint。见 [命令行界面](https://cn.vitejs.dev/guide/#command-line-interface)。
   *
   * @default false
   */
  build: boolean;
  /**
   * Whether to enable the cache. Stylelint disables it by default. The plugin enables it for speed.
   *
   * 是否启用缓存。Stylelint 默认关掉。插件默认打开，为了快一点。
   *
   * @default true
   */
  cache: boolean;
  /**
   * Use the plugin's custom overlay instead of Vite's native error overlay.
   *
   * The native overlay renders Stylelint's ANSI-colored `string` output verbatim. Color is lost in the browser, or the escape codes show through. The custom overlay renders structured results natively. It also works when `lintInWorker` is on, which the native overlay does not.
   *
   * In an environment without a DOM entry (mini-programs, SSR, headless tests), the runtime does not load, and no overlay appears. If the server returns an HTML entry and the runtime does not ping within the grace window, the plugin warns once. It then prints to the terminal only.
   *
   * The panel follows the current results. A file that no longer reports a problem leaves the panel. A deleted file also leaves the panel. The panel keeps its scroll position when results update.
   *
   * The runtime uses Vite's WebSocket. When `server.hmr` or `server.ws` is disabled, the plugin warns once and falls back to Vite's native overlay or terminal output.
   *
   * - `false`: keep Vite's native overlay. With `lintInWorker` there is no overlay at all.
   * - `true`: use the custom overlay with default styling.
   * - `{...}`: use the custom overlay with the given styling.
   *
   * This option applies under `serve` only. In `build` mode the native `context.error` blocking behavior is always preserved.
   *
   * 用插件的自定义遮罩层，替代 Vite 原生错误遮罩层。
   *
   * 原生遮罩层把 Stylelint 带 ANSI 颜色的 `string` 输出原样渲染。浏览器里颜色丢失，或者直接显示转义字符。自定义遮罩层原生渲染结构化结果。它还能配合 `lintInWorker` 使用，原生遮罩层做不到。
   *
   * 环境里没有 DOM 入口时（小程序、SSR、无头测试），运行时不会加载，也就没有遮罩层。如果服务端返回了 HTML 入口，但运行时在宽限期内没有 ping，插件警告一次，之后只打到终端。
   *
   * 面板跟随当前结果。文件不再报告问题后，面板移除该文件。文件被删除后，面板也移除它。结果更新时，面板保留当前滚动位置。
   *
   * 运行时使用 Vite 的 WebSocket。关掉 `server.hmr` 或 `server.ws` 时，插件警告一次，并退回 Vite 原生遮罩层或终端输出。
   *
   * - `false`：保留 Vite 原生遮罩层。配合 `lintInWorker` 时完全没有遮罩层。
   * - `true`：使用自定义遮罩层，默认样式。
   * - `{...}`：使用自定义遮罩层，按给定配置定制样式。
   *
   * 这个选项只在 `serve` 下生效。`build` 模式下始终保留原生 `context.error` 的阻塞行为。
   *
   * @default false
   */
  customOverlay: false | true | CustomOverlayOptions;
  /**
   * Run Stylelint under `serve`. See [Command Line Interface](https://vite.dev/guide/#command-line-interface).
   *
   * 在 `serve` 下运行 Stylelint。见 [命令行界面](https://cn.vitejs.dev/guide/#command-line-interface)。
   *
   * @default true
   */
  dev: boolean;
  /**
   * Emit found errors. Enabled by default.
   *
   * 输出发现的错误。默认开启。
   *
   * @default true
   */
  emitError: boolean;
  /**
   * Emit found errors as warnings. Useful while prototyping. This flips the output channel only; the formatter still prints the original severity. When `emitWarningAsError` is on too, a promoted warning still counts as an error for the output channel.
   *
   * 把发现的错误当警告输出。做原型时可以打开。这个选项只翻转输出通道，格式化器仍然打印原始级别。同时开了 `emitWarningAsError` 时，被提升的警告在输出通道里仍算错误。
   *
   * @default false
   */
  emitErrorAsWarning: boolean;
  /**
   * Emit found warnings. Enabled by default.
   *
   * 输出发现的警告。默认开启。
   *
   * @default true
   */
  emitWarning: boolean;
  /**
   * Emit found warnings as errors. Disabled by default. This flips the output channel only; the formatter still prints the original severity. When `emitErrorAsWarning` is on too, an error that was not flipped still counts as an error for the output channel.
   *
   * 把发现的警告当错误输出。默认关闭。这个选项只翻转输出通道，格式化器仍然打印原始级别。同时开了 `emitErrorAsWarning` 时，没有被翻转的错误在输出通道里仍算错误。
   *
   * @default false
   */
  emitWarningAsError: boolean;
  /**
   * The files not to lint. Most projects never change it. Change it only when the `include` and `exclude` ranges overlap.
   *
   * The plugin always ignores the virtual module. You do not configure that here.
   *
   * Relative patterns resolve against the Vite `root`, which defaults to `process.cwd()`. The value must be a valid [Picomatch 4](https://github.com/micromatch/picomatch) pattern.
   *
   * Patterns match the complete path. To exclude a directory, write `dist/**`; a bare directory name such as `dist` matches only that path. The default excludes every `node_modules` directory, including nested ones.
   *
   * A full-project scan (`lintOnStart` on, or `lintDirtyOnly` off) passes each pattern to Stylelint as a negated glob (`!pattern`). So the value must also be a glob that Stylelint understands. In every mode, a file that this value matches is neither reported nor fixed.
   *
   * 不要校验的文件。大多数项目不用改它。只有 `include` 和 `exclude` 范围重合时才需要调整。
   *
   * 插件总是忽略虚拟模块。这里不用配置。
   *
   * 相对模式按 Vite 的 `root` 解析，`root` 默认是 `process.cwd()`。选项值要符合 [Picomatch 4](https://github.com/micromatch/picomatch) 的写法。
   *
   * 模式匹配完整路径。要排除某个目录，写 `dist/**`；只写目录名 `dist` 只会匹配这个路径本身。默认值会排除所有 `node_modules` 目录，包括嵌套的目录。
   *
   * 全项目扫描时（开了 `lintOnStart`，或者关了 `lintDirtyOnly`），插件把每个模式加上 `!` 前缀传给 Stylelint。所以它还得是 Stylelint 认得的 glob。无论哪种模式，被这个选项值匹配到的文件既不会上报，也不会被修复。
   */
  exclude: FilterPattern;
  /**
   * The formatter name, path or function. The plugin formats the filtered results itself, using the same names, paths and signatures as [Stylelint's formatter option](https://stylelint.io/user-guide/options/#formatter).
   *
   * A relative path resolves against the Vite `root`. A formatter file must export a function as its default export.
   *
   * 格式化器的名称、路径或函数。插件自己格式化过滤后的结果，支持的名称、路径和函数签名与 [Stylelint 的格式化器选项](https://stylelint.io/user-guide/options/#formatter)一致。
   *
   * 相对路径按 Vite 的 `root` 解析。格式化器文件必须默认导出函数。
   *
   * @default "string"
   */
  formatter: string | StylelintFormatter;
  /**
   * The files to lint. Most projects never change it. Change it only when the `include` and `exclude` ranges overlap.
   *
   * Relative patterns resolve against the Vite `root`, which defaults to `process.cwd()`. Stylelint resolves the patterns of a full-project scan from its `cwd` option, which the plugin defaults to the Vite `root`.
   *
   * - The plugin selects modules with [Vite's `createFilter`](https://vite.dev/guide/api-plugin#filtering-include-exclude-pattern), built from `include` and `exclude`. The value must be a valid [Picomatch 4](https://github.com/micromatch/picomatch) pattern.
   * - Vite normalizes a module id to forward slashes before it tests the id ([path normalization](https://vite.dev/guide/api-plugin#path-normalization)). Write the patterns with forward slashes, also on Windows.
   * - A full-project scan (`lintOnStart` on, or `lintDirtyOnly` off) passes the value to [stylelint.lint](https://stylelint.io/user-guide/node-api/) as `files`. The value must also be a glob that Stylelint understands. Stylelint 18 resolves globs with [tinyglobby](https://github.com/SuperchupuDev/tinyglobby).
   *
   * The filter accepts a module id with a query after the path. So a pattern that selects `src/a.css` also selects `src/a.css?inline`, and a pattern that selects `src/App.vue` also selects `src/App.vue?type=style`.
   *
   * Do not start a pattern with `!`. The filter does not support a negated pattern. Put the file in `exclude` instead.
   *
   * Empty strings are ignored. If no pattern remains, the plugin lints nothing, even with `lintOnStart` on or `lintDirtyOnly` off.
   *
   * 要校验的文件。大多数项目不用改它。只有 `include` 和 `exclude` 范围重合时才需要调整。
   *
   * 相对模式按 Vite 的 `root` 解析，`root` 默认是 `process.cwd()`。全项目扫描时，Stylelint 从它的 `cwd` 选项解析模式，插件把 `cwd` 默认设成 Vite 的 `root`。
   *
   * - 插件用 [Vite 的 `createFilter`](https://vite.dev/guide/api-plugin#filtering-include-exclude-pattern) 和 `include`、`exclude` 挑选模块。选项值要符合 [Picomatch 4](https://github.com/micromatch/picomatch) 的写法。
   * - Vite 先按[路径规范化](https://vite.dev/guide/api-plugin#path-normalization)把模块 id 统一成正斜杠，再测试它。模式里也写正斜杠，Windows 上同样如此。
   * - 全项目扫描时（开了 `lintOnStart`，或者关了 `lintDirtyOnly`），插件把选项值作为 `files` 传给 [stylelint.lint](https://stylelint.io/user-guide/node-api/)。选项值还得是 Stylelint 认得的 glob。Stylelint 18 用 [tinyglobby](https://github.com/SuperchupuDev/tinyglobby) 解析 glob。
   *
   * 模块 id 的路径匹配时，过滤器也接受路径后面带查询串的 id。所以能选中 `src/a.css` 的模式也会选中 `src/a.css?inline`，能选中 `src/App.vue` 的模式也会选中 `src/App.vue?type=style`。
   *
   * 不要在模式开头写 `!`。过滤器不支持否定模式。要排除文件，请写进 `exclude`。
   *
   * 空字符串会被忽略。如果最后没有任何模式，插件不会校验任何文件，即使开了 `lintOnStart` 或关了 `lintDirtyOnly`。
   */
  include: FilterPattern;
  /**
   * Outside the `buildStart` hook, lint only the files a request touches. The files matched by `exclude` are skipped.
   *
   * When this option is off, the plugin lints the whole project once per build: the files that `include` matches, minus the files that `exclude` matches. In dev, after a matching file changes, the next matching transform scans the project again.
   *
   * Concurrent transforms are batched into one Stylelint call. With `lintOnStart` on, the full-scan results are reused until a file changes.
   *
   * 在 `buildStart` 之外，只校验本次请求涉及的文件。被 `exclude` 匹配到的文件跳过。
   *
   * 关掉这个选项时，插件每次构建只扫描一次全项目：`include` 匹配到的文件，减去 `exclude` 匹配到的文件。开发模式下，匹配的文件变化后，下一次匹配的 transform 会重新扫描。
   *
   * 并发的 transform 会合并成一次 Stylelint 调用。开了 `lintOnStart` 时，全量扫描结果会一直复用，直到文件变化。
   *
   * @default true
   */
  lintDirtyOnly: boolean;
  /**
   * Lint in a [worker](https://nodejs.org/api/worker_threads.html).
   *
   * A worker keeps Vite fast. The trade-off: the build no longer stops on Stylelint errors, and Vite's native overlay is gone. The terminal still prints the errors. The custom overlay still works with `lintInWorker`.
   *
   * The plugin clones the options into the worker. An option that cannot be cloned, such as a formatter function or a `customSyntax` object with functions, fails with an error. Use a formatter name or path string, or turn `lintInWorker` off.
   *
   * The build waits for the worker to finish its lint jobs before it stops the worker. The wait is limited to 120 s in build and 10 s under `serve`. After that, the plugin stops the worker and warns that results can be missing.
   *
   * Concurrent transform ids are batched in a short window and linted in one Stylelint call. In watch mode the worker stays alive across rebuilds, resets its scan caches at each `buildStart`, and stops when the watcher closes. A normal build stops the worker when the build ends.
   *
   * [vite-plugin-checker](https://github.com/fi3ework/vite-plugin-checker) solves the same problem. Pick whichever fits your setup.
   *
   * 在 [worker](https://nodejs.org/api/worker_threads.html) 里校验。
   *
   * 放到 worker 里校验，Vite 跑得更快。代价是构建不会因为 Stylelint 报错停下来，Vite 原生遮罩层也没了。终端照样打印错误。开 `lintInWorker` 时自定义遮罩层依然可用。
   *
   * 插件会把选项克隆进 worker。不能克隆的选项，例如格式化器函数或带函数的 `customSyntax` 对象，会直接报错。请改用格式化器名称或路径字符串，或者关掉 `lintInWorker`。
   *
   * 构建收尾时会等 worker 跑完手头的校验任务再停掉它，最多等 120 秒，`serve` 下最多等 10 秒。超过这个时间，插件会停掉 worker，并警告可能有结果缺失。
   *
   * 短时间窗口内并发的 transform id 会合并成一次 Stylelint 调用。watch 模式下 worker 在多次重建之间保持存活，每次 `buildStart` 重置扫描缓存，watcher 关闭时停掉。普通构建在构建结束时停掉 worker。
   *
   * [vite-plugin-checker](https://github.com/fi3ework/vite-plugin-checker) 解决的是同一个问题。挑一个顺手的就行。
   *
   * @default false
   */
  lintInWorker: boolean;
  /**
   * Lint the files matched by `include` once, in the `buildStart` hook.
   *
   * The scan results are reused by later transforms until a file changes, so each problem is reported once. With `fix: true`, the cache holds the post-fix results. Each watch rebuild resets the scan and runs `lintOnStart` again.
   *
   * Under `serve`, a lint error is logged and the server still starts. Under `build`, a lint error fails the build.
   *
   * Without a cache, and without `lintInWorker`, this makes Vite's first start noticeably slower.
   *
   * 在 `buildStart` 钩子里，把 `include` 匹配到的文件校验一次。
   *
   * 扫描结果会被后续 transform 复用，直到文件变化，所以每个问题只上报一次。开了 `fix: true` 时，缓存里是修复后的结果。每次 watch 重建都会重置扫描，并重新执行 `lintOnStart`。
   *
   * `serve` 下，校验报错会记录到日志，开发服务器仍然启动。`build` 下，校验报错会让构建失败。
   *
   * 没有缓存、又没开 `lintInWorker` 时，Vite 第一次启动会明显变慢。
   *
   * @default false
   */
  lintOnStart: boolean;
  /**
   * The path to the Stylelint used for linting. The plugin loads it with a [dynamic import](https://javascript.info/modules-dynamic-imports). A relative path resolves against the Vite `root`. Read [Vite server.fs options](https://vite.dev/config/server-options#server-fs-strict) first.
   *
   * 用于校验的 Stylelint 路径。底层用 [dynamic import](https://javascript.info/modules-dynamic-imports) 加载。相对路径按 Vite 的 `root` 解析。请先读 [Vite server.fs 选项](https://cn.vitejs.dev/config/server-options#server-fs-strict)。
   *
   * @default "stylelint"
   */
  stylelintPath: string;

  /**
   * Run Stylelint when Vite runs under Vitest (`process.env.VITEST`). A plain `vite --mode test` run does not apply. See [Configuring Vitest](https://vitest.dev/guide/#configuring-vitest).
   *
   * Vitest 运行 Vite 时（`process.env.VITEST`）运行 Stylelint。普通 `vite --mode test` 不会生效。见 [配置 Vitest](https://cn.vitest.dev/guide/)。
   *
   * @default false
   */
  test: boolean;
}
export type StylelintPluginUserOptions = Partial<StylelintPluginOptions>;

/**
 * Options owned by the plugin after defaults are applied. `cache`, `cwd`,
 * `fix` and the rest of Stylelint's linter options stay out, so no plugin key
 * can leak into `stylelint.lint()`. `formatter` stays: the plugin formats the
 * filtered results itself and gives Stylelint a no-op formatter.
 */
export type PluginOptions = Omit<
  StylelintPluginOptions,
  Exclude<keyof Stylelint.LinterOptions, "formatter">
>;

/**
 * Normalized options: plugin behavior and Stylelint linter options are kept
 * apart so no plugin key can leak into the Stylelint call.
 */
export interface ResolvedOptions {
  plugin: PluginOptions;
  stylelint: StylelintLinterOptions;
}

export type SeverityOptions = Pick<
  PluginOptions,
  "emitError" | "emitErrorAsWarning" | "emitWarning" | "emitWarningAsError"
>;

/**
 * Custom overlay styling and behavior options.
 *
 * 自定义遮罩层的样式与行为配置。
 */
export interface CustomOverlayOptions {
  /**
   * Whether the panel starts open.
   * - `true`: always open.
   * - `false`: always collapsed.
   * - `"error"`: open only when there is at least one error.
   *
   * 面板是否默认展开。
   * - `true`：始终展开。
   * - `false`：始终折叠。
   * - `"error"`：仅当存在错误时展开。
   *
   * @default "error"
   */
  initialIsOpen?: boolean | "error";
  /**
   * Position of the overlay badge/panel on the viewport.
   *
   * 遮罩层徽标/面板在视口中的位置。
   *
   * @default "br"
   */
  position?: "tl" | "tr" | "bl" | "br";
  /**
   * Override the overlay's CSS variables. Keys are the predefined variable names; values are CSS values.
   *
   * 覆盖遮罩层的 CSS 变量。键是预定义的变量名；值是 CSS 值。
   */
  theme?: Partial<Record<ThemeKey, string>>;
  /**
   * z-index of the overlay. Exposed because Design Systems may occupy high z-index layers.
   *
   * 遮罩层的 z-index。暴露此选项是因为设计系统可能占用高 z-index 层级。
   *
   * @default 99998
   */
  zIndex?: number;
}

/**
 * Predefined CSS variable keys exposed for `CustomOverlayOptions.theme`.
 *
 * 为 `CustomOverlayOptions.theme` 暴露的预定义 CSS 变量键。
 */
export type ThemeKey =
  | "--vite-plugin-stylelint-bg"
  | "--vite-plugin-stylelint-panel-bg"
  | "--vite-plugin-stylelint-error"
  | "--vite-plugin-stylelint-warning"
  | "--vite-plugin-stylelint-text"
  | "--vite-plugin-stylelint-font-mono"
  | "--vite-plugin-stylelint-radius";

/**
 * Structured payload pushed from server to the custom overlay runtime.
 * Decoupled from Stylelint's `LintResult` to stay stable across Stylelint versions.
 *
 * 从服务端推送到自定义遮罩层运行时的结构化数据。与 Stylelint 的 `LintResult` 解耦，以跨 Stylelint 版本保持稳定。
 */
export interface OverlayPayload {
  results: Array<{
    filePath: string;
    messages: Array<{
      line: number;
      column: number;
      severity: "error" | "warning";
      ruleId: string | null;
      message: string;
    }>;
  }>;
}

export type WorkerRequest =
  | { type: "flush" }
  | { type: "invalidate"; id: string }
  | { type: "lint"; ids: string[] }
  | { type: "remove"; id: string }
  | { type: "reset" };

export type WorkerResponse =
  | { type: "error"; error: SerializedError }
  | { type: "flushed" }
  | { type: "overlay-payload"; payload: OverlayPayload | undefined };

export type TextType = "error" | "warning" | "plugin";
