---
description: "vite-plugin-stylelint 各主版本的升级步骤，包括只提供 ESM 的 7.0。"
---

# 升级

## 升级到 7.0

7.0 是主版本。它移除了 CommonJS 构建，要求 Vite 8 和 Stylelint 18，并把 `include`、`exclude` 改为按 Vite 的 root 解析。

### 1. 确认版本要求

| 工具      | 版本                      |
| --------- | ------------------------- |
| Node      | `^20.19.0 \|\| >=22.12.0` |
| Vite      | `^8.0.0`                  |
| Stylelint | `^18.0.0`                 |

Stylelint 18 要求 Node `^22.22.2 || ^24.15.0 || >=26`，比插件自己的范围高。两个范围取更高的那个。按 Node、Vite、Stylelint、插件的顺序升级。[版本兼容性](./compatibility)页面有完整的表。

```sh
npm install vite-plugin-stylelint@^7 -D
```

### 2. 移除 `@types/stylelint`

Stylelint 18 自带类型。装了 `@types/stylelint` 反而会遮住它们。

```sh
npm uninstall @types/stylelint
```

### 3. 把 `require` 换成 `import`

包不再提供 CommonJS 入口。

- `vite.config.ts` 和 `vite.config.mjs` 不用改。
- CommonJS 配置（`vite.config.cjs`）要改成 `vite.config.mjs`，或者在 `package.json` 里设置 `"type": "module"`。
- 用 `require("vite-plugin-stylelint")` 加载插件的工具会报 `ERR_REQUIRE_ESM`。请改用 `import`。

### 4. 检查 `include` 和 `exclude`

这两个选项现在都按 Vite 的 root 解析。以前的版本按 `process.cwd()` 解析相对模式。

如果脚本从别的目录启动 Vite，`src/**/*.css` 这样的模式匹配的是 `vite.config.ts` 旁边的文件，不是工作目录旁边的文件。如果你要的就是这个行为，保持原样。否则请改成绝对路径。

全项目扫描会把按 root 解析后的模式传给 `stylelint.lint`，所以它们也必须能被你的 Stylelint 配置识别。

### 默认值

6.x 到 7.0.0 没有改动任何默认值。7.0.1 把默认 `exclude` 改为 `['**/node_modules/**']`，会排除嵌套的 `node_modules` 目录；虚拟模块仍然始终忽略。

## 升级到 6.0

### 移除 `chokidar`

6.0.0 移除了 `chokidar` 选项，没有替代选项。在 5.x 里，`chokidar: true` 会为 `include` 里的模式另起一个 watcher；6.x 只通过 Vite 自己的钩子校验。

删掉这个选项。6.x 只校验 Vite 处理到的模块，所以通过 `@import` 引入的文件单独变化时不会再校验。想在启动时扫描整个项目，请设置 `lintOnStart: true`；其余情况请在单独进程或 CI 里跑 Stylelint。

### 确认 Node 版本

6.0.0 要求 Node `>=18`。5.x 接受 `>=14.18`。

## 升级到 5.0

5.0.0 新增了 `lintDirtyOnly` 选项（默认 `true`）。5.0.1 新增了 `test` 选项（默认 `false`）。

## 升级到 4.0

4.0.0 改了构建产物。`main` 指向 `dist/index.cjs`，`module` 指向 `dist/index.js`。它要求 Node `>=14.18`。

有两个默认值变了：

- `build` 是 `false`。3.x 里是 `true`，想在构建时继续校验就设置 `build: true`。
- `cacheLocation` 是 `.stylelintcache`。3.x 里是 Vite 缓存目录下的一个路径。

## 升级到 3.0

### 模式只接受字符串

3.0.0 的 `include` 和 `exclude` 只接受字符串。正则表达式的写法不再可用，请改成 glob。默认 `include` 改为 `src` 下的 glob，默认 `exclude` 改为 `['node_modules', 'virtual:']`，所以虚拟模块默认就会被忽略。

### 换掉 `throwOnError` 和 `throwOnWarning`

3.0.0 移除了这两个已废弃的别名。请改用 `emitError` 和 `emitWarning`。

### 启动时扫描

3.0.0 新增了 `lintOnStart`（默认 `false`）。它在 `buildStart` 钩子里把 `include` 匹配到的文件校验一次。

## 升级到 2.0

2.0.0 和 1.x 向后兼容。

- `throwOnError` 和 `throwOnWarning` 标记为废弃，改用 `emitError` 和 `emitWarning`，两者默认都是 `true`。旧名字在 2.x 里仍可用。
- `stylelintPath` 可以指定插件加载哪个 Stylelint 模块，默认 `"stylelint"`。
- 传给插件的 Stylelint 选项会转发给 `stylelint.lint`，所以 `fix`、`cache` 等选项可以和插件选项放在同一个对象里。
