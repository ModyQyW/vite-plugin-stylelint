---
description: "插件接受的全部选项：fix、cache 等 Stylelint 共享选项，以及文件匹配、worker、浮层、错误上报等插件特有选项。"
---

# 选项配置

插件在一个对象里接收 Stylelint [shared options](https://stylelint.io/user-guide/options) 和插件特有的额外选项。`files` 选项总是会被插件覆盖。

下面每个选项都注明引入的版本，以及之后改变默认值或含义的版本。

## 共享选项

下面列常用的几个，其余见上面的链接。

### `fix`

- 类型：`boolean`
- 默认值：`false`
- 引入：v1.0.0

是否让 Stylelint 改写它能修的问题。

### `cache`

- 类型：`boolean`
- Stylelint 默认值：`false`
- 插件默认值：`true`
- 引入：v1.0.0

是否启用缓存。Stylelint 默认关掉。插件默认打开，为了快一点。

### `cacheLocation`

- 类型：`string`
- 默认值：`.stylelintcache`
- 引入：v1.2.0
- 变化：v4.0.0，默认值改为 `.stylelintcache`。更早的版本把缓存放在 Vite 的缓存目录里。

缓存文件的位置。

## 额外选项

### `test`

- 类型：`boolean`
- 默认值：`false`
- 引入：v5.0.1

Vitest 运行 Vite 时（`process.env.VITEST`）运行 Stylelint。普通 `vite --mode test` 不会生效。见 [配置 Vitest](https://cn.vitest.dev/guide/)。

### `dev`

- 类型：`boolean`
- 默认值：`true`
- 引入：v3.2.0

是否在 `serve` 下运行 Stylelint。见 [命令行界面](https://cn.vitejs.dev/guide/#command-line-interface)。

### `build`

- 类型：`boolean`
- 默认值：`false`
- 引入：v3.2.0
- 变化：v4.0.0，默认值改为 `false`。

是否在 `build` 下运行 Stylelint。见 [命令行界面](https://cn.vitejs.dev/guide/#command-line-interface)。

### `include`

- 类型：`string | string[]`
- 默认值：`["src/**/*.{css,scss,sass,less,styl,vue,svelte}"]`
- 引入：v1.0.0
- 变化：v1.1.1，默认值改为正则表达式，`src` 之外的文件也会匹配。
- 变化：v2.2.0，默认包含 `.svelte` 文件。
- 变化：v3.0.0，只接受字符串，默认值改为 `src` 下的 glob。
- 变化：v7.0.0，相对模式按 Vite 的 root 解析，过滤器也接受查询串。
- 变化：v7.0.1，忽略空字符串，列表为空时不校验任何文件。

要校验的文件。大多数项目不用改它。只有 `include` 和 `exclude` 范围重合时才需要调整。

相对模式按 Vite 的 `root` 解析，`root` 默认是 `process.cwd()`。全项目扫描时，Stylelint 从它的 `cwd` 选项解析模式，插件把 `cwd` 默认设成 Vite 的 `root`。

- 插件用 [Vite 的 `createFilter`](https://vite.dev/guide/api-plugin#filtering-include-exclude-pattern) 和 `include`、`exclude` 挑选模块。选项值要符合 [Picomatch 4](https://github.com/micromatch/picomatch) 的写法。
- Vite 先按[路径规范化](https://vite.dev/guide/api-plugin#path-normalization)把模块 id 统一成正斜杠，再测试它。模式里也写正斜杠，Windows 上同样如此。
- 全项目扫描时（开了 `lintOnStart`，或者关了 `lintDirtyOnly`），插件把选项值作为 `files` 传给 [stylelint.lint](https://stylelint.io/user-guide/node-api/)。选项值还得是 Stylelint 认得的 glob。Stylelint 18 用 [tinyglobby](https://github.com/SuperchupuDev/tinyglobby) 解析 glob。

模块 id 的路径匹配时，过滤器也接受路径后面带查询串的 id。所以 `src/**/*.css` 也会选中 `src/a.css?inline`，`src/**/*.vue` 也会选中 `src/App.vue?type=style`。

不要在模式开头写 `!`。过滤器不支持否定模式。要排除文件，请写进 `exclude`。

空字符串会被忽略。如果最后没有任何模式，插件不会校验任何文件，即使开了 `lintOnStart` 或关了 `lintDirtyOnly`。

### `exclude`

- 类型：`string | string[]`
- 默认值：`['**/node_modules/**']`
- 引入：v1.0.0
- 变化：v3.0.0，只接受字符串，默认值包含 `virtual:`。
- 变化：v7.0.0，相对模式按 Vite 的 root 解析。
- 变化：v7.0.1，默认值改为 `['**/node_modules/**']`，会排除嵌套的 `node_modules` 目录。

不要校验的文件。大多数项目不用改它。只有 `include` 和 `exclude` 范围重合时才需要调整。

插件总是忽略虚拟模块。这里不用配置。

相对模式按 Vite 的 `root` 解析，`root` 默认是 `process.cwd()`。选项值要符合 [Picomatch 4](https://github.com/micromatch/picomatch) 的写法。

模式匹配完整路径。要排除某个目录，写 `dist/**`；只写目录名 `dist` 只会匹配这个路径本身。

全项目扫描时（开了 `lintOnStart`，或者关了 `lintDirtyOnly`），插件把每个模式加上 `!` 前缀传给 Stylelint。所以它还得是 Stylelint 认得的 glob。无论哪种模式，被这个选项值匹配到的文件既不会上报，也不会被修复。

### `stylelintPath`

- 类型：`string`
- 默认值：`"stylelint"`
- 引入：v2.0.0

用于校验的 Stylelint 路径。底层用 [dynamic import](https://javascript.info/modules-dynamic-imports) 加载。相对路径按 Vite 的 `root` 解析。请先读 [Vite server.fs 选项](https://cn.vitejs.dev/config/server-options#server-fs-strict)。

### `formatter`

- 类型：`string | function`
- 默认值：`"string"`
- 引入：v1.0.0

格式化器的名称、路径或函数。插件自己格式化过滤后的结果，支持的名称、路径和函数签名与 [Stylelint 的格式化器选项](https://stylelint.io/user-guide/options/#formatter)一致。相对路径按 Vite 的 `root` 解析。格式化器文件必须默认导出函数。

### `lintInWorker`

- 类型：`boolean`
- 默认值：`false`
- 引入：v4.3.0

在 [worker](https://nodejs.org/api/worker_threads.html) 里校验。

放到 worker 里校验，Vite 跑得更快。代价是构建不会因为 Stylelint 报错停下来，Vite 原生遮罩层也没了。终端照样打印错误。开 `lintInWorker` 时自定义遮罩层依然可用。

插件会把选项克隆进 worker。不能克隆的选项，例如格式化器函数或带函数的 `customSyntax` 对象，会直接报错。请改用格式化器名称或路径字符串，或者关掉 `lintInWorker`。

构建收尾时会等 worker 跑完手头的校验任务再停掉它，最多等 120 秒，`serve` 下最多等 10 秒。超过这个时间，插件会停掉 worker，并警告可能有结果缺失。

短时间窗口内并发的 transform id 会合并成一次 Stylelint 调用。watch 模式下 worker 在多次重建之间保持存活，每次 `buildStart` 重置扫描缓存，watcher 关闭时停掉。普通构建在构建结束时停掉 worker。

[vite-plugin-checker](https://github.com/fi3ework/vite-plugin-checker) 解决的是同一个问题。挑一个顺手的就行。

### `customOverlay`

- 类型：`boolean | CustomOverlayOptions`
- 默认值：`false`
- 引入：v6.3.0

```ts
interface CustomOverlayOptions {
  initialIsOpen?: boolean | "error";
  position?: "tl" | "tr" | "bl" | "br";
  theme?: Partial<Record<ThemeKey, string>>;
  zIndex?: number;
}
```

用插件的自定义遮罩层，替代 Vite 原生错误遮罩层。

原生遮罩层把 Stylelint 带 ANSI 颜色的 `string` 输出原样渲染。浏览器里颜色丢失，或者直接显示转义字符。自定义遮罩层原生渲染结构化结果。它还能配合 `lintInWorker` 使用，原生遮罩层做不到。

环境里没有 DOM 入口时（小程序、SSR、无头测试），运行时不会加载，也就没有遮罩层。如果服务端返回了 HTML 入口，但运行时在宽限期内没有 ping，插件警告一次，之后只打到终端。

面板跟随当前结果。文件不再报告问题后，面板移除该文件。文件被删除后，面板也移除它。结果更新时，面板保留当前滚动位置。

运行时使用 Vite 的 WebSocket。关掉 `server.hmr` 或 `server.ws` 时，插件警告一次，并退回 Vite 原生遮罩层或终端输出。

- `false`：保留 Vite 原生遮罩层。配合 `lintInWorker` 时完全没有遮罩层。
- `true`：使用自定义遮罩层，默认样式。
- `{...}`：使用自定义遮罩层，按给定配置定制样式。

这个选项只在 `serve` 下生效。`build` 模式下始终保留原生 `context.error` 的阻塞行为。

#### `customOverlay.position`

- 类型：`"tl" | "tr" | "bl" | "br"`
- 默认值：`"br"`
- 引入：v6.3.0

设置遮罩层徽标和面板在视口中的位置。

#### `customOverlay.initialIsOpen`

- 类型：`boolean | "error"`
- 默认值：`"error"`
- 引入：v6.3.0

控制面板是否默认展开。设为 `"error"` 时，仅在存在至少一个错误时展开面板。

#### `customOverlay.zIndex`

- 类型：`number`
- 默认值：`99998`
- 引入：v6.3.0

设置遮罩层的 CSS `z-index`，避免被高层级界面元素遮挡。

#### `customOverlay.theme`

- 类型：`Partial<Record<ThemeKey, string>>`
- 引入：v6.3.0

覆盖遮罩层预定义的 CSS 变量。支持以下键名：

- `--vite-plugin-stylelint-bg`
- `--vite-plugin-stylelint-panel-bg`
- `--vite-plugin-stylelint-error`
- `--vite-plugin-stylelint-warning`
- `--vite-plugin-stylelint-text`
- `--vite-plugin-stylelint-font-mono`
- `--vite-plugin-stylelint-radius`

### `lintOnStart`

- 类型：`boolean`
- 默认值：`false`
- 引入：v3.0.0

在 `buildStart` 钩子里，把 `include` 匹配到的文件校验一次。

扫描结果会被后续 transform 复用，直到文件变化，所以每个问题只上报一次。开了 `fix: true` 时，缓存里是修复后的结果。每次 watch 重建都会重置扫描，并重新执行 `lintOnStart`。

`serve` 下，校验报错会记录到日志，开发服务器仍然启动。`build` 下，校验报错会让构建失败。

没有缓存、又没开 `lintInWorker` 时，Vite 第一次启动会明显变慢。

### `lintDirtyOnly`

- 类型：`boolean`
- 默认值：`true`
- 引入：v5.0.0

在 `buildStart` 之外，只校验本次请求涉及的文件。被 `exclude` 匹配到的文件跳过。

关掉这个选项时，插件每次构建只扫描一次全项目：`include` 匹配到的文件，减去 `exclude` 匹配到的文件。开发模式下，匹配的文件变化后，下一次匹配的 transform 会重新扫描。

并发的 transform 会合并成一次 Stylelint 调用。开了 `lintOnStart` 时，全量扫描结果会一直复用，直到文件变化。

### `emitError`

- 类型：`boolean`
- 默认值：`true`
- 引入：v2.0.0

输出发现的错误。

### `emitErrorAsWarning`

- 类型：`boolean`
- 默认值：`false`
- 引入：v2.1.0

把发现的错误当警告输出。做原型时可以打开。这个选项只翻转输出通道，格式化器仍然打印原始级别。同时开了 `emitWarningAsError` 时，被提升的警告在输出通道里仍算错误。

### `emitWarning`

- 类型：`boolean`
- 默认值：`true`
- 引入：v2.0.0

输出发现的警告。

### `emitWarningAsError`

- 类型：`boolean`
- 默认值：`false`
- 引入：v2.1.0

把发现的警告当错误输出。这个选项只翻转输出通道，格式化器仍然打印原始级别。同时开了 `emitErrorAsWarning` 时，没有被翻转的错误在输出通道里仍算错误。
