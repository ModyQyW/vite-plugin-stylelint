/// <reference types="vite/client" />
// Browser-side custom overlay runtime. Self-contained: no imports from node-side
// modules, because this file is built to a single ESM bundle and inlined into the
// served page. Native DOM + Shadow DOM; zero runtime dependencies.
//
// The runtime is injected only in environments with an `index.html` entry
// (transformIndexHtml). In SSR/headless it is still served but `inject()` guards
// on `typeof document`, so it no-ops. Mini-program builds never trigger
// transformIndexHtml, so the runtime is never injected there.

// `constants.ts` has only type imports of its own, so importing these event
// names keeps the browser bundle standalone and avoids a second copy to sync.
import { WS_OVERLAY_EVENT, WS_RUNTIME_LOADED_EVENT } from "../constants";
// Type-only import is erased at build time; does not create a runtime dep.
import type { CustomOverlayOptions, OverlayPayload } from "../types";

const OVERLAY_TAG = "vite-plugin-stylelint-overlay";

const DEFAULT_THEME: Record<string, string> = {
  "--vite-plugin-stylelint-bg": "#1e1e1e",
  "--vite-plugin-stylelint-panel-bg": "#252525ee",
  "--vite-plugin-stylelint-error": "#f48771",
  "--vite-plugin-stylelint-warning": "#cca700",
  "--vite-plugin-stylelint-text": "#d4d4d4",
  "--vite-plugin-stylelint-font-mono":
    "ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace",
  "--vite-plugin-stylelint-radius": "6px",
};

const POSITION_STYLES: Record<
  NonNullable<CustomOverlayOptions["position"]>,
  { host: string; panel: string }
> = {
  // Panel uses position: fixed, so percentages are relative to the viewport,
  // not :host. Use explicit offsets: badge (~48px tall incl. margin) + gap.
  tl: { host: "top:0;left:0;", panel: "top:56px;left:16px;" },
  tr: { host: "top:0;right:0;", panel: "top:56px;right:16px;" },
  bl: { host: "bottom:0;left:0;", panel: "bottom:56px;left:16px;" },
  br: { host: "bottom:0;right:0;", panel: "bottom:56px;right:16px;" },
};

const normalizeConfig = (
  // `undefined` is reachable: the preamble JSON-serializes the config, which
  // drops an undefined value into a missing property.
  overlayConfig: false | true | CustomOverlayOptions | undefined,
): Required<Omit<CustomOverlayOptions, "theme">> & {
  theme: CustomOverlayOptions["theme"];
} => {
  // Normalize `false`, `true`, `undefined`, and `null` to an empty object.
  // JavaScript callers can pass values that TypeScript types reject.
  const cfg: CustomOverlayOptions =
    overlayConfig && typeof overlayConfig === "object" ? overlayConfig : {};
  const { initialIsOpen, position, theme, zIndex } = cfg;
  return {
    // The bundle targets ES2020. `Object.hasOwn` is ES2022, so do not use it.
    position:
      typeof position === "string" &&
      Object.keys(POSITION_STYLES).includes(position)
        ? position
        : "br",
    initialIsOpen:
      initialIsOpen === true ||
      initialIsOpen === false ||
      initialIsOpen === "error"
        ? initialIsOpen
        : "error",
    zIndex:
      typeof zIndex === "number" && Number.isFinite(zIndex) ? zIndex : 99_998,
    theme: theme && typeof theme === "object" ? theme : undefined,
  };
};

const escapeHtml = (s: string): string =>
  s
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");

class VitePluginStylelintOverlay extends HTMLElement {
  private readonly shadow: ShadowRoot;
  private payload: OverlayPayload | undefined;
  private isOpen = false;
  private userToggled = false;
  private config = normalizeConfig(false);
  private readonly onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && this.isOpen && this.totalProblems > 0) {
      this.toggle();
    }
  };

  constructor() {
    super();
    this.shadow = this.attachShadow({ mode: "open" });
  }

  // Public API called by inject() before the element is connected.
  setConfig(config: ReturnType<typeof normalizeConfig>) {
    this.config = config;
  }

  connectedCallback() {
    window.addEventListener("keydown", this.onKeyDown);
    this.renderShell();
  }

  disconnectedCallback() {
    window.removeEventListener("keydown", this.onKeyDown);
  }

  private get hasError(): boolean {
    return (
      this.payload?.results.some((r) =>
        r.messages.some((m) => m.severity === "error"),
      ) ?? false
    );
  }

  private get totalCount(): { errors: number; warnings: number } {
    let errors = 0;
    let warnings = 0;
    for (const result of this.payload?.results ?? []) {
      for (const message of result.messages) {
        if (message.severity === "error") {
          errors += 1;
        } else {
          warnings += 1;
        }
      }
    }
    return { errors, warnings };
  }

  private get totalProblems(): number {
    const { errors, warnings } = this.totalCount;
    return errors + warnings;
  }

  private resolveOpenState(): boolean {
    const { initialIsOpen } = this.config;
    if (initialIsOpen === true) {
      return true;
    }
    if (initialIsOpen === false) {
      return false;
    }
    // "error": open iff there is at least one error
    return this.hasError;
  }

  setPayload(payload: OverlayPayload | undefined) {
    this.payload = payload;
    // Respect explicit toggles once the user has interacted; otherwise follow
    // initialIsOpen policy on each update so fixing the last error collapses.
    // biome-ignore lint/suspicious/noUnnecessaryConditions: the rule treats a class field initialised to `false` as a constant.
    if (!this.userToggled) {
      this.isOpen = this.resolveOpenState();
    }
    if (this.isConnected) {
      this.renderBody();
    }
  }

  private toggle() {
    if (this.totalProblems === 0) {
      return;
    }
    this.userToggled = true;
    this.isOpen = !this.isOpen;
    this.renderBody();
  }

  private renderShell() {
    const { position, zIndex, theme } = this.config;
    const defaultThemeDecls = Object.entries(DEFAULT_THEME)
      .map(([k, v]) => `${k}:${v};`)
      .join("");
    const pos = POSITION_STYLES[position];

    this.shadow.innerHTML = `
      <style>
        :host {
          all: initial;
          ${defaultThemeDecls}
          display: block;
          position: fixed;
          ${pos.host}
          z-index: ${zIndex};
        }
        .root {
          font-family: var(--vite-plugin-stylelint-font-mono);
          color: var(--vite-plugin-stylelint-text);
        }
        .badge {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          margin: 16px;
          padding: 8px 14px;
          background: var(--vite-plugin-stylelint-bg);
          color: var(--vite-plugin-stylelint-text);
          border-radius: var(--vite-plugin-stylelint-radius);
          border: 0;
          cursor: pointer;
          font-family: inherit;
          text-align: left;
          user-select: none;
          font-size: 13px;
          line-height: 1;
          box-shadow: 0 2px 8px rgba(0,0,0,0.35);
        }
        .badge:disabled {
          cursor: default;
        }
        .badge:focus-visible {
          outline: 2px solid var(--vite-plugin-stylelint-text);
          outline-offset: 2px;
        }
        .badge .dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: var(--vite-plugin-stylelint-error);
        }
        .badge .dot.warn { background: var(--vite-plugin-stylelint-warning); }
        .badge .dot.ok { background: #4ec9b0; }
        .panel {
          position: fixed;
          ${pos.panel}
          width: calc(100vw - 32px);
          height: calc(100dvh - 96px);
          overflow: auto;
          background: var(--vite-plugin-stylelint-panel-bg);
          border-radius: var(--vite-plugin-stylelint-radius);
          box-shadow: 0 4px 24px rgba(0,0,0,0.5);
          padding: 12px 0;
          opacity: 0;
          visibility: hidden;
          transform: translateY(8px);
          transition: opacity 0.2s ease, transform 0.2s ease, visibility 0.2s;
          pointer-events: none;
        }
        .panel.open {
          opacity: 1;
          visibility: visible;
          transform: translateY(0);
          pointer-events: auto;
        }
        @media (prefers-reduced-motion: reduce) {
          .panel {
            transition: none;
            transform: none;
          }
        }
        .file {
          padding: 10px 16px;
          border-bottom: 1px solid rgba(255,255,255,0.08);
        }
        .file:last-child { border-bottom: none; }
        .file-path {
          color: var(--vite-plugin-stylelint-text);
          opacity: 0.75;
          margin-bottom: 8px;
          font-size: 13px;
          font-weight: 600;
          word-break: break-all;
        }
        .msg {
          display: flex;
          flex-wrap: wrap;
          gap: 4px 10px;
          padding: 3px 0;
          font-size: 13px;
          line-height: 1.5;
        }
        .msg .sev {
          flex: 0 0 auto;
          font-weight: 700;
          text-transform: uppercase;
          font-size: 11px;
          letter-spacing: 0.5px;
        }
        .msg .sev.error { color: var(--vite-plugin-stylelint-error); }
        .msg .sev.warning { color: var(--vite-plugin-stylelint-warning); }
        .msg .loc {
          flex: 0 0 auto;
          opacity: 0.75;
        }
        .msg .text {
          flex: 1 1 auto;
          min-width: 0;
          overflow-wrap: anywhere;
        }
        .msg .rule {
          opacity: 0.72;
          font-style: italic;
        }
        .empty {
          padding: 16px;
          opacity: 0.75;
          font-size: 13px;
        }
      </style>
      <div class="root">
        <button type="button" class="badge" part="badge" aria-controls="panel" aria-expanded="false" disabled>
          <span class="dot"></span>
          <span class="label">Stylelint</span>
        </button>
        <div class="panel" part="panel" id="panel"></div>
      </div>
    `;

    const root = this.shadow.querySelector(".root") as HTMLDivElement;
    if (theme && typeof theme === "object") {
      const allowedKeys = Object.keys(DEFAULT_THEME);
      for (const [key, value] of Object.entries(theme)) {
        if (allowedKeys.includes(key) && typeof value === "string") {
          root.style.setProperty(key, value);
        }
      }
    }

    const badge = this.shadow.querySelector(".badge") as HTMLButtonElement;
    badge.addEventListener("click", () => this.toggle());

    this.isOpen = this.resolveOpenState();
    this.renderBody();
  }

  private renderBody() {
    const badge = this.shadow.querySelector(
      ".badge",
    ) as HTMLButtonElement | null;
    const panel = this.shadow.querySelector(".panel") as HTMLDivElement | null;
    if (!(badge && panel)) {
      return;
    }

    const dot = badge.querySelector(".dot") as HTMLSpanElement;
    const label = badge.querySelector(".label") as HTMLSpanElement;
    const { errors, warnings } = this.totalCount;

    if (errors > 0) {
      dot.className = "dot";
      label.textContent = `Stylelint ${errors} error${errors > 1 ? "s" : ""}${
        warnings > 0 ? ` / ${warnings} warning${warnings > 1 ? "s" : ""}` : ""
      }`;
    } else if (warnings > 0) {
      dot.className = "dot warn";
      label.textContent = `Stylelint ${warnings} warning${warnings > 1 ? "s" : ""}`;
    } else {
      dot.className = "dot ok";
      label.textContent = "Stylelint";
    }

    const total = errors + warnings;
    badge.disabled = total === 0;
    // biome-ignore lint/suspicious/noUnnecessaryConditions: the rule treats a class field initialised to `false` as a constant.
    const expanded = this.isOpen && total > 0;
    panel.classList.toggle("open", expanded);
    // Screen readers read the panel state from the badge.
    badge.setAttribute("aria-expanded", String(expanded));

    // biome-ignore lint/suspicious/noUnnecessaryConditions: the rule treats a class field initialised to `false` as a constant.
    if (!this.isOpen || total === 0 || !this.payload) {
      panel.innerHTML = `<div class="empty">No problems</div>`;
      return;
    }

    const { scrollTop } = panel;
    const html = this.payload.results
      .map((result) => {
        const msgs = result.messages
          .map((m) => {
            const sev = m.severity === "error" ? "error" : "warning";
            const loc =
              m.line > 0
                ? `<span class="loc">${m.line}:${m.column}</span>`
                : "";
            return `<div class="msg">
              <span class="sev ${sev}">${m.severity}</span>
              ${loc}
              <span class="text">${escapeHtml(m.message)}</span>
              ${m.ruleId ? `<span class="rule">${escapeHtml(m.ruleId)}</span>` : ""}
            </div>`;
          })
          .join("");
        return `<div class="file">
          <div class="file-path">${escapeHtml(result.filePath)}</div>
          ${msgs}
        </div>`;
      })
      .join("");
    panel.innerHTML = html;
    // Replacing `innerHTML` resets `scrollTop`. Restore the reader's position.
    panel.scrollTop = scrollTop;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "vite-plugin-stylelint-overlay": VitePluginStylelintOverlay;
  }
}

/**
 * Mount the overlay custom element and wire the WebSocket events.
 *
 * Guarded for non-DOM environments (SSR, headless tests): if `document` is
 * absent, this is a no-op and the runtime-loaded ping is skipped, which tells
 * the server to fall back to terminal-only output.
 */
export function inject({
  overlayConfig,
}: {
  overlayConfig: false | true | CustomOverlayOptions;
}) {
  if (typeof document === "undefined") {
    return;
  }

  if (!customElements.get(OVERLAY_TAG)) {
    customElements.define(OVERLAY_TAG, VitePluginStylelintOverlay);
  }

  if (document.querySelector(OVERLAY_TAG)) {
    return;
  }

  const config = normalizeConfig(overlayConfig);
  const el = document.createElement(OVERLAY_TAG);
  el.setConfig(config);
  document.body.appendChild(el);

  if (import.meta.hot) {
    import.meta.hot.on(
      WS_OVERLAY_EVENT,
      (payload: OverlayPayload | undefined) => {
        el.setPayload(payload);
      },
    );
    // Tell the server this client loaded; the server gates WS pushes on this so
    // it can warn + degrade to terminal-only in environments where the runtime
    // never loads (mini-programs, no index.html entry).
    import.meta.hot.send(WS_RUNTIME_LOADED_EVENT);
  }
}
