# vite-plugin-stylelint

English | [简体中文](./README.zh-CN.md)

<div style="display: flex; justify-content: center; align-items: center; gap: 8px;">
  <a href="https://github.com/ModyQyW/vite-plugin-stylelint/blob/main/LICENSE">
    <img
      src="https://img.shields.io/github/license/ModyQyW/vite-plugin-stylelint?style=for-the-badge"
      alt="License"
    >
  </a>
  <a href="https://www.npmjs.com/package/vite-plugin-stylelint">
    <img
      src="https://img.shields.io/npm/v/vite-plugin-stylelint?style=for-the-badge"
      alt="npm"
    >
  </a>
  <a href="https://www.npmjs.com/package/vite-plugin-stylelint">
    <img
      src="https://img.shields.io/npm/dm/vite-plugin-stylelint?style=for-the-badge"
      alt="npm downloads"
    >
  </a>
</div>

## Introduction

Stylelint plugin for Vite. Supports Vite v8 and Stylelint v18. Requires `node ^20.19.0 || >=22.12.0`. The package is ESM only.

See the [documentation](https://vite-plugin-stylelint.modyqyw.top/) for usage, options and examples.

> You may also want the [ESLint plugin for Vite](https://github.com/ModyQyW/vite-plugin-eslint2).

## Install

```sh
npm install vite-plugin-stylelint -D
```

`vite-plugin-stylelint` does not install or configure Stylelint for you. Install Stylelint v18.

```sh
npm install stylelint@^18 -D
```

Stylelint 18 needs configs that support it. `stylelint-config-recommended@^19` is one.

## Usage

```typescript
// vite.config.ts
import { defineConfig } from "vite";
import stylelint from "vite-plugin-stylelint";

export default defineConfig({
  plugins: [stylelint()],
});
```

## Acknowledge

Initially forked from [gxmari007/vite-plugin-eslint](https://github.com/gxmari007/vite-plugin-eslint).

## Contributors

This project was created by [ModyQyW](https://github.com/ModyQyW).

Thanks to [all contributors](https://github.com/ModyQyW/vite-plugin-stylelint/graphs/contributors) for their contributions!

## Sponsors

If this package is helpful to you, please consider [sponsoring](https://github.com/ModyQyW/sponsors). It keeps the project developed and maintained.

<p align="center">
  <a
    href="https://cdn.jsdelivr.net/gh/ModyQyW/sponsors/sponsorkit/sponsors.svg"
  >
    <img
      src="https://cdn.jsdelivr.net/gh/ModyQyW/sponsors/sponsorkit/sponsors.svg"
    >
  </a>
</p>
