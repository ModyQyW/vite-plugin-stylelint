import { RUNTIME_CLIENT_RUNTIME_PATH } from "../constants";
import type { CustomOverlayOptions } from "../types";

const TRAILING_SLASH = /\/$/u;

/**
 * Compose the inline script that bootstraps the custom overlay.
 *
 * The script statically imports the runtime virtual module (resolved by the
 * plugin's `resolveId`/`load` hooks) and calls `inject()` with the resolved
 * overlay config. `overlayConfig` is JSON-serialized into the script; `<` is
 * escaped so a config value cannot close the inline script element.
 *
 * Mirrors vite-plugin-checker's preamble approach, minus its reconnect/buffer
 * protocol (single linter needs no cross-reconnect resume).
 */
export const composePreambleCode = ({
  base = "/",
  overlayConfig,
}: {
  base?: string;
  overlayConfig: false | true | CustomOverlayOptions;
}): string => {
  const prefix = base.startsWith("/") ? base.replace(TRAILING_SLASH, "") : "";
  const runtimePath = JSON.stringify(
    `${prefix}${RUNTIME_CLIENT_RUNTIME_PATH}`,
  ).replace(/</gu, "\\u003c");
  const serialized = JSON.stringify(overlayConfig).replace(/</gu, "\\u003c");
  return `
import { inject } from ${runtimePath};
inject({ overlayConfig: ${serialized} });
`;
};
