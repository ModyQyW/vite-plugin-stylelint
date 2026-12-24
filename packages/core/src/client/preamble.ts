import { RUNTIME_CLIENT_RUNTIME_PATH } from "../constants";
import type { CustomOverlayOptions } from "../types";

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
  overlayConfig,
}: {
  overlayConfig: false | true | CustomOverlayOptions;
}): string => {
  const serialized = JSON.stringify(overlayConfig).replace(/</gu, "\\u003c");
  return `
import { inject } from "${RUNTIME_CLIENT_RUNTIME_PATH}";
inject({ overlayConfig: ${serialized} });
`;
};
