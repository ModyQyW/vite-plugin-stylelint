# 贡献 vite-plugin-stylelint

感谢你有兴趣贡献！这份指南介绍项目架构和本地开发环境怎么搭。

## 前置条件

- Node.js 24（见 `.node-version`；根 `engines` 允许 `^22.22.2 || >=24.15.0`，CI 测试 22、24 和 26）。
- pnpm 12（通过 `only-allow` 强制）。具体版本由 `package.json` 的 `packageManager` 固定。
- 想跑示例的话，需要 Stylelint v18。

## 本地开发

```sh
# 1. 克隆并安装
git clone https://github.com/ModyQyW/vite-plugin-stylelint.git
cd vite-plugin-stylelint
pnpm install

# 2. 以 watch 模式启动核心包（每次改动重新构建 dist/）
pnpm dev

# 3. 在另一个终端，用本地构建产物跑示例
pnpm -C examples/react-ts dev
# 或：pnpm -C examples/react-ts build
```

示例通过 `workspace:*` 链接到核心包，读到的是 `packages/core/dist/` 里的当前产物。迭代时让 `pnpm dev` 一直开着。

### 常用脚本

| 命令             | 用途                                                |
| ---------------- | --------------------------------------------------- |
| `pnpm dev`       | watch 构建所有包                                    |
| `pnpm build`     | 一次性构建（tsdown → `dist/`）                      |
| `pnpm typecheck` | 对仓库和文档站点分别跑 `tsc --noEmit`               |
| `pnpm test`      | 跑一次 vitest                                       |
| `pnpm fix`       | 自动修格式和安全的 lint 问题（Biome，经 ultracite） |
| `pnpm check`     | 只报告格式和 lint 问题，不改文件                    |
| `pnpm docs:dev`  | 本地运行 Rspress 文档站点                           |

### 验证改动

提 PR 之前，把 CI 会跑的命令在本地跑一遍：

```sh
pnpm fix && pnpm check && pnpm typecheck && pnpm test && pnpm build && pnpm docs:build && pnpm -r --filter=./examples/* run build
```

最后一条会用本地构建的插件跑一遍示例，能抓到单元测试看不到的运行时问题。

`pnpm test` 包含 `linter.integration.test.ts`，它用装好的 Stylelint 校验一个临时项目。Stylelint 的 Node API 一旦有破坏性改动，测试会先失败，而不是等到用户构建时才炸。

## 架构

插件对 Vite 处理过的模块运行 Stylelint。调度逻辑集中在一个深模块（`Linter`）里，由两个轻量 adapter 按 `lintInWorker` 选项分别驱动。

```mermaid
flowchart TD
  subgraph Adapters["Adapter（懂 Vite，驱动生命周期）"]
    Index["index.ts<br/>主线程 adapter"]
    Worker["worker.ts<br/>worker adapter"]
  end

  subgraph Linter["Linter 深模块（linter.ts）"]
    CreateLinter["createLinter(resolved, adapters, root)<br/>lint(ids) / lintMany(ids) / lintAll() / reset()"]
    LintFiles["lintFiles<br/>批处理调度 + 扫描缓存<br/>lint（exclude 作为否定 glob）→ 过滤 → report"]
    FilterResults["filterResults<br/>纯数据：(linterResult, options) → { results, textType, errored }"]
    Report["report<br/>format + emit（context.error / console.log）"]
    ShouldIgnore["shouldIgnoreModule<br/>虚拟模块 / filter / vue-svelte style 语义"]
  end

  Stylelint[("stylelint 实例<br/>+ formatter")]
  Client["client/<br/>遮罩层运行时 + preamble"]

  Index -- "lint(ids) / lintAll()" --> CreateLinter
  Worker -- "lint(id) / lintMany(ids) / lintAll() / reset" --> CreateLinter
  Index -. "注入运行时（serve + customOverlay）" .-> Client
  CreateLinter --> LintFiles
  LintFiles --> ShouldIgnore
  LintFiles --> FilterResults
  LintFiles --> Report
  LintFiles --> Stylelint
```

### 模块职责

| 模块                  | 角色                                                                                                                                                                                                                                                                                                                           | 知晓的概念                                     |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------- |
| `index.ts`            | 主线程 adapter。持有 `worker` / `linter`，接 Vite 钩子（`apply`、`configResolved`、`configureServer`、`buildStart`、`resolveId`、`load`、`transformIndexHtml`、`transform`、`buildEnd`、`closeBundle`、`closeWatcher`），把 transform 的 id 和它的 watch files 合成一批，watch 模式下复用 linter 和 worker，并负责遮罩层握手。 | Vite 插件生命周期、worker 生命周期、遮罩层握手 |
| `worker.ts`           | worker adapter。在短窗口内把 `lint` 消息合并成一个 `lintMany` 任务，排队执行，排空队列后回复 `flush`，`reset` 时运行 `lintAll`，并把遮罩数据和序列化错误发回主线程。约 100 行。                                                                                                                                                | 只有 Node `worker_threads`                     |
| `linter.ts`           | 深模块。包含 `createLinter`、`lintMany`、`reset`、扫描缓存和 lint 批处理调度、`filterResults`（纯函数，导出供测试）、`OverlayManager`、`report`、`shouldIgnoreModule`（导出供测试）以及所有私有协作函数。                                                                                                                      | 只有 Stylelint，不涉及 Vite / worker           |
| `utils.ts`            | `getOptions`，把用户选项拆成 `{ plugin, stylelint }`；模式归一化和基于 root 的过滤器编译。                                                                                                                                                                                                                                     | 只有选项的形状                                 |
| `serialized-error.ts` | 跨 worker 边界序列化 `Error`（name、message、stack 和 cause 链），并在主线程还原。                                                                                                                                                                                                                                             | 只有 `Error`                                   |
| `client/`             | 自定义遮罩层的浏览器侧。`preamble.ts` 生成内联启动脚本，`runtime.ts` 打包成独立的 ESM（Shadow DOM，无 import），负责渲染面板并完成 WebSocket 握手。                                                                                                                                                                            | DOM、插件自己的 WebSocket 事件                 |

### 关键设计规则

- **`Linter` 是唯一知道怎么调度一次 lint 的地方。** Adapter 把外部世界（Vite 钩子、worker 消息）翻译成 `lint(ids)` / `lintMany(ids)` / `lintAll()` 调用，自己绝不拼 `stylelint.lint(...)` 加 formatter。
- **`context` 是 per-call 参数，不是闭包变量。** Vite 的 transform 钩子是并发执行的：共享的 context 会在并发 lint 之间被覆盖，emit 就会跑到别的模块的 `PluginContext` 上。主线程 adapter 在调用时传 `this`，`serve` 的 `buildStart` 钩子传一个不抛异常的 logger adapter；worker 不传，只输出到 stdout。
- **`adapters` 是两个 adapter 之间的接缝。** `createLinter(resolved, adapters, root)` 接受可选的 `emit`（写出格式化文本）、`onOverlayPayload`（发送结构化遮罩数据）和 `onError`（报告 Stylelint 启动失败）。
- **transform id 会在短窗口内批处理。** 主线程里并发的 `lint(id, context)` 调用会在 linter 中合并，并保留每个模块的 context；worker 里 `lint` 消息会合并成一个 `lintMany(ids)` 任务。每批只调用一次 Stylelint，并做一次遮罩 `upsert`。
- **`buildEnd` 会等 worker 排空，watch 重建会复用它。** 主线程等待 `flush` 回复，构建时最多等 120 秒，`serve` 下最多等 10 秒，超时会发出警告并终止 worker。普通构建在 `buildEnd` 停止 worker；非 watch 模式下 `closeBundle` 会停掉剩余的 worker。watch 模式下 `buildStart` 复用 worker 和 linter，发送 `reset` 清空扫描缓存并重新触发 `lintOnStart`，watcher 关闭时由 `closeWatcher` 停止 worker。创建 worker 前先检查选项是否能被 structured clone，崩溃的 worker 会在下一次校验时按需重建。
- **同一轮构建共用一次全项目校验。** 关闭 `lintDirtyOnly` 后，后续 transform 共用首次扫描，`lintOnStart` 也可以请求这次扫描。扫描成功后记录文件；后续 transform 复用结果，直到 watcher 变更或 `invalidate` 移除该路径；`fix: true` 时缓存修复后的结果。每轮 watch 重建都会重置扫描。全项目扫描会替换遮罩表，因此已经不在磁盘上的文件会失去自己的条目。
- **被排除的文件不会交给 Stylelint。** Stylelint 在 `lint()` 内部写入修复，所以全项目扫描把每个 `exclude` 模式作为否定 glob 传入。被排除的文件既不会上报，也不会被改写。
- **`filterResults` 只处理纯数据。** `(linterResult, options) → { results, textType, errored }`，没有 I/O，也没有 stylelint 实例，emit 过滤和 textType 的判断靠它来测。它不改传入的对象。无效选项警告和解析错误会保留，并始终走错误通道。`textType` 使用双翻转后的有效级别：同时开了 `emitErrorAsWarning` 时，被提升的警告仍算错误；被翻转的错误则不算。`report`（format + emit）保持私有，由 `createLinter` 和示例覆盖。
- **worker 的颜色和主线程一致。** worker 的 stdout 是管道不是 TTY，picocolors 在模块加载时就会关掉颜色。`index.ts` 通过 `getWorkerEnv` 把主线程的颜色支持传过去，尊重用户显式设置的 `NO_COLOR` / `FORCE_COLOR`，只有父进程是 TTY 时才强制开颜色。
- **`.vue` / `.svelte` 的 style 语义和 ESLint 插件相反。** Stylelint 校验的是 `<style>` 块，所以 `xxx.vue?type=style` / `yyy.svelte?type=style` 模块保留，不带 `?type=style` 的普通 `.vue` / `.svelte` 模块忽略。见 `shouldIgnoreModule`。
- **插件选项和 Stylelint 选项共用一个命名空间。** `StylelintPluginOptions` 继承 `StylelintLinterOptions` 的其余字段，`formatter` 放宽为接受路径字符串。`getOptions` 把用户对象拆成 `ResolvedOptions { plugin, stylelint }`：插件自己的字段在 `plugin` 里设默认值，`cache`（默认 `true`）、`cwd`、`fix` 以及其余 Stylelint linter 选项留在 `stylelint`。`createLinter` 只把 `resolved.stylelint` 展开进 `stylelint.lint()`，所以插件选项不会泄漏给 Stylelint。`formatter` 留在 `plugin`：插件自己格式化过滤后的结果，给 Stylelint 的是 no-op formatter。

### 自定义遮罩层

`serve` 下开启 `customOverlay` 时，`index.ts` 通过 `transformIndexHtml` 注入运行时，等浏览器 ping 回 `vite:stylelint:runtime-loaded`，之后才把数据推到 `vite:stylelint:overlay`。

数据可能在 ping 之前到达，也可能在 `configureServer` 之前到达。这类数据先存在 `pendingPayload`，收到 ping 时插件补发。worker 模式下由 worker 通过 `parentPort` 把数据转给主线程，走同一条路径。

关掉 `server.hmr` 或 `server.ws` 时，`configResolved` 警告一次并禁用自定义遮罩层，退回终端输出。

返回 HTML 入口时启动降级计时。如果 `OVERLAY_DEGRADE_GRACE_MS`（2000 毫秒）内没有收到 ping，说明运行时加载失败。插件警告一次，并停止推送。之后收到 ping 时恢复推送。服务关闭时，`closeBundle` 和 `closeWatcher` 清除计时器。

### 新增一个插件选项

1. 在 `types.ts` 的 `StylelintPluginOptions` / `StylelintPluginUserOptions` 里加字段，配上和现有风格一致的双语 JSDoc 注释。
2. 在 `getOptions`（`utils.ts`）里对应的组（`plugin` 或 `stylelint`）设默认值。
3. 如果这个选项影响过滤或 textType 的判断，扩展 `filterResults`，并在 `linter.test.ts` 补测试；如果有文档，同步更新 `docs/docs/*/guide/options.md` 的中英文页面。

## 文档站点

文档站点用 Rspress。工作区包是 `docs/`：

```tree
docs/
├── rspress.config.ts   # 站点配置：语言、导航、head 标签
├── seo.ts              # canonical、Open Graph 和 JSON-LD head 标签
├── docs/               # 内容根目录，一种语言一个目录
│   ├── en/
│   ├── zh/
│   └── public/         # robots.txt、_headers 和 Open Graph 图
└── tsconfig.json
```

`pnpm docs:build` 时 Rspress 会额外生成 `llms.txt`、`llms-full.txt` 和每页对应的 Markdown 文件，agent 不用先把 HTML 转成文本就能读。导航和侧边栏来自各语言目录里的 `_nav.json` 和 `_meta.json`。中英文页面要保持一致：标题相同，命令相同。

## 提交

- CI 在 Linux、macOS、Windows 上分别用 Node.js 22、24、26 跑 `pnpm check`、`pnpm build`、示例构建、`pnpm test`、`pnpm typecheck` 和 `pnpm docs:build`。项目没有 git hook，推之前自己跑一遍。发布工作流在发布前运行 `pnpm check`、`pnpm typecheck` 和 `pnpm test`。
- `pnpm release`（lerna）会通过 `preversion` 跑 `pnpm fix`、`pnpm typecheck` 和 `pnpm test`。
- 提交信息遵循 [Conventional Commits](https://www.conventionalcommits.org/)（`feat:`、`fix:`、`refactor:`、`docs:`、`chore:`）。
