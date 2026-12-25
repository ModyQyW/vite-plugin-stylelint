import type { Colors } from "picocolors/types";
import type { TextType } from "./types";

export const STYLELINT_SEVERITY = {
  ERROR: "error",
  WARNING: "warning",
} as const;

export const PLUGIN_NAME = "vite:stylelint";

export const LINT_BATCH_WINDOW_MS = 10;

// WebSocket event names for the custom overlay handshake and payload push.
// Client → server: runtime-loaded ping (sent once on runtime load).
// Server → client: overlay payload push (after each lint).
export const WS_RUNTIME_LOADED_EVENT = "vite:stylelint:runtime-loaded";
export const WS_OVERLAY_EVENT = "vite:stylelint:overlay";

// Virtual module ID for the custom overlay runtime.
export const RUNTIME_CLIENT_RUNTIME_PATH = "/@vite-plugin-stylelint-runtime";

export const COLOR_MAPPING: Record<
  TextType,
  keyof Omit<Colors, "isColorSupported">
> = {
  error: "red",
  warning: "yellow",
  plugin: "magenta",
};
