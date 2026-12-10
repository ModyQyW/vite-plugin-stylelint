---
description: "The Vite, Stylelint, @types/stylelint and Node.js ranges of each vite-plugin-stylelint release."
---

# Version Compatibility

Each release supports one range of Vite, Stylelint, `@types/stylelint` and Node. Read the table before you upgrade. Run `npm ls vite-plugin-stylelint` to see which version you have.

## Requirements

| Plugin        | Vite         | Stylelint      | `@types/stylelint` | Node                      |
| ------------- | ------------ | -------------- | ------------------ | ------------------------- |
| 7.x           | `^8`         | `^18`          | Not declared       | `^20.19.0 \|\| >=22.12.0` |
| 6.4.0 – 6.4.1 | `^2` to `^8` | `^13` to `^18` | `^13`, optional    | `>=18`                    |
| 6.1.0 – 6.3.0 | `^2` to `^8` | `^13` to `^17` | `^13`, optional    | `>=18`                    |
| 6.0.3 – 6.0.4 | `^2` to `^7` | `^13` to `^17` | `^13`, optional    | `>=18`                    |
| 6.0.1 – 6.0.2 | `^2` to `^7` | `^13` to `^16` | `^13`, optional    | `>=18`                    |
| 6.0.0         | `^2` to `^6` | `^13` to `^16` | `^13`, optional    | `>=18`                    |
| 5.3.0 – 5.3.1 | `^2` to `^5` | `^13` to `^16` | `^13`, optional    | `>=14.18`                 |
| 5.2.1         | `^2` to `^5` | `^13` to `^15` | `^13`, optional    | `>=14.18`                 |
| 5.0.0 – 5.2.0 | `^2` to `^4` | `^13` to `^15` | `^13`, optional    | `>=14.18`                 |
| 4.2.0 – 4.3.0 | `^2` to `^4` | `^13` to `^15` | `^13`, optional    | `>=14.18`                 |
| 4.0.0 – 4.1.8 | `^2` to `^4` | `^13` to `^14` | `^13`, optional    | `>=14.18`                 |
| 3.0.8 – 3.3.3 | `^2` to `^3` | `^13` to `^14` | `^13`, optional    | `>=12.2`                  |
| 2.3.0 – 3.0.7 | `^2` to `^3` | `^13` to `^14` | `^13`, optional    | Not declared              |
| 2.2.2 – 2.2.3 | `^2`         | `^13` to `^14` | `^13`, optional    | Not declared              |
| 1.0.0 – 2.2.1 | `^2`         | Not declared   | Not declared       | Not declared              |

- `@types/stylelint` "optional" means the package manager does not install it and does not warn when it is missing. Install it only when your Stylelint version has no types of its own.
- 7.x does not declare `@types/stylelint`. Stylelint 18 ships its own types. Remove `@types/stylelint` from the project, because it can hide the types that Stylelint 18 provides.
- Stylelint 18 needs Node `^22.22.2 || ^24.15.0 || >=26`, which is higher than the plugin's own range. Use the higher of the two.

## Module format

Version 7.x is ESM only. The package exports one entry: `dist/index.mjs`, with `dist/index.d.mts` for the types. `require("vite-plugin-stylelint")` fails with `ERR_REQUIRE_ESM`.

- `vite.config.ts` and `vite.config.mjs` need no change. Use `import`.
- A CommonJS config (`vite.config.cjs`) must become `vite.config.mjs`, or the project must set `"type": "module"` in its `package.json`.
- A tool that loads the plugin with `require` must switch to `import`.

Version 6.x and earlier export both ESM and CommonJS.

## If the ranges do not match

A package manager prints a peer dependency warning after install. A real mismatch shows up at runtime instead: Vite refuses to start, or Stylelint fails to load.

1. Read the warning first. It names the package and the ranges.
2. Upgrade the host tool (Vite, Stylelint, Node) or pin the plugin to a release that supports it. The table above and [Upgrade](./upgrade) give the release.
