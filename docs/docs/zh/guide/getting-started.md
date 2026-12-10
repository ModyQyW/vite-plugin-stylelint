---
description: "安装 vite-plugin-stylelint，在 vite.config.ts 里注册，并确认项目使用的 Node.js 版本。"
---

# 起步

## 总览

`vite-plugin-stylelint` 在 Vite 里运行 Stylelint。支持 Vite v8 和 Stylelint v18。

插件要求 Node.js `^20.19.0 || >=22.12.0`，和 Vite 8 相同。Stylelint 18 要求 Node.js `^22.22.2 || ^24.15.0 || >=26`。建议总是使用 Node.js 最新 LTS 版本。

这个包只提供 ESM，没有 CommonJS 入口。

> 如果是 Nuxt 项目，请使用 [@nuxtjs/stylelint-module](https://github.com/nuxt-modules/stylelint)。

> 你可能还需要 [Vite ESLint 插件](https://github.com/ModyQyW/vite-plugin-eslint2)。

## 安装

```sh
npm install vite-plugin-stylelint -D
```

`vite-plugin-stylelint` 不会替你安装和配置 Stylelint。你需要自己安装 Stylelint v18 和它依赖的配置包。

```sh
npm install stylelint@^18 -D
```

Stylelint 18 需要支持它的配置包。`stylelint-config-recommended@^19` 就是其中一个。

## 使用

```typescript
// vite.config.ts
import { defineConfig } from "vite";
import stylelint from "vite-plugin-stylelint";

export default defineConfig({
  plugins: [stylelint()],
});
```

## 致谢

最初从 [gxmari007/vite-plugin-eslint](https://github.com/gxmari007/vite-plugin-eslint) 分叉出来。

## 贡献者们

该项目由 [ModyQyW](https://github.com/ModyQyW) 创建。

感谢 [所有贡献者](https://github.com/ModyQyW/vite-plugin-stylelint/graphs/contributors) 的付出！

## 赞助

如果这个包对你有帮助，可以考虑 [赞助](https://github.com/ModyQyW/sponsors)。它让项目能持续开发和维护。

<p align="center">
  <a
    href="https://cdn.jsdelivr.net/gh/ModyQyW/sponsors/sponsorkit/sponsors.svg"
  >
    <img
      src="https://cdn.jsdelivr.net/gh/ModyQyW/sponsors/sponsorkit/sponsors.svg"
    >
  </a>
</p>
