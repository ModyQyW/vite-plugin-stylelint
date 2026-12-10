---
description: "Install vite-plugin-stylelint, register it in vite.config.ts, and check the Node.js version your project uses."
---

# Getting Started

## Overview

`vite-plugin-stylelint` runs Stylelint inside Vite. It supports Vite v8 and Stylelint v18.

The plugin needs Node.js `^20.19.0 || >=22.12.0`, the same range as Vite 8. Stylelint 18 needs Node.js `^22.22.2 || ^24.15.0 || >=26`.

The package is ESM only. It has no CommonJS entry.

> For Nuxt projects, use [@nuxtjs/stylelint-module](https://github.com/nuxt-modules/stylelint).

> You may also want the [Vite ESLint plugin](https://github.com/ModyQyW/vite-plugin-eslint2).

## Install

```sh
npm install vite-plugin-stylelint -D
```

`vite-plugin-stylelint` does not install or configure Stylelint for you. Install Stylelint v18 and the configs it needs.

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
