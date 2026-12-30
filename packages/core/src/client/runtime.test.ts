// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import type { OverlayPayload } from "../types";
import { inject } from "./runtime";

const OVERLAY_TAG = "vite-plugin-stylelint-overlay";

const getOverlay = () => document.querySelector(OVERLAY_TAG);

const makePayload = (
  messages: { severity: "error" | "warning"; message: string }[],
): OverlayPayload => ({
  results: [
    {
      filePath: "/src/a.css",
      messages: messages.map(({ severity, message }) => ({
        line: 1,
        column: 2,
        severity,
        ruleId: null,
        message,
      })),
    },
  ],
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("overlay runtime", () => {
  it("mounts one element and exposes the shell", async () => {
    inject({ overlayConfig: true });
    inject({ overlayConfig: true });

    const overlays = Array.from(document.querySelectorAll(OVERLAY_TAG));
    expect(overlays).toHaveLength(1);
    const [overlay] = overlays;
    await customElements.whenDefined(OVERLAY_TAG);
    expect(overlay.shadowRoot?.querySelector(".badge")).not.toBeNull();
  });

  it("renders counts, opens on error, and escapes message text", () => {
    inject({ overlayConfig: { initialIsOpen: "error" } });
    const overlay = getOverlay();
    expect(overlay).not.toBeNull();
    if (!overlay) {
      return;
    }

    overlay.setPayload(
      makePayload([
        { severity: "error", message: "<img src=x onerror=alert(1)>" },
        { severity: "warning", message: "use a color" },
      ]),
    );

    const badge = overlay.shadowRoot?.querySelector(".badge");
    const panel = overlay.shadowRoot?.querySelector(".panel");
    expect(badge?.querySelector(".label")?.textContent).toBe(
      "Stylelint 1 error / 1 warning",
    );
    expect(badge?.getAttribute("aria-expanded")).toBe("true");
    expect(panel?.classList.contains("open")).toBe(true);
    expect(panel?.innerHTML).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(panel?.innerHTML).not.toContain("<img");

    overlay.setPayload(
      makePayload([{ severity: "warning", message: "use a color" }]),
    );
    expect(badge?.querySelector(".label")?.textContent).toBe(
      "Stylelint 1 warning",
    );
    expect(badge?.getAttribute("aria-expanded")).toBe("false");
    expect(panel?.classList.contains("open")).toBe(false);

    overlay.setPayload(undefined);
    expect(badge?.querySelector(".label")?.textContent).toBe("Stylelint");
    expect(badge?.querySelector(".dot")?.className).toBe("dot ok");
  });

  it("keeps a user-opened panel open across payload updates", () => {
    inject({ overlayConfig: { initialIsOpen: false } });
    const overlay = getOverlay();
    expect(overlay).not.toBeNull();
    if (!overlay) {
      return;
    }

    overlay.setPayload(makePayload([{ severity: "error", message: "broken" }]));
    const badge = overlay.shadowRoot?.querySelector(".badge");
    const panel = overlay.shadowRoot?.querySelector(".panel");
    expect(badge).not.toBeNull();
    expect(panel).not.toBeNull();
    if (!(badge && panel)) {
      return;
    }
    expect(panel.classList.contains("open")).toBe(false);

    badge.dispatchEvent(new Event("click"));
    expect(panel.classList.contains("open")).toBe(true);

    overlay.setPayload(
      makePayload([{ severity: "error", message: "still broken" }]),
    );
    expect(panel.classList.contains("open")).toBe(true);
  });

  it("ignores badge clicks with zero problems so later errors still auto-open", () => {
    inject({ overlayConfig: { initialIsOpen: "error" } });
    const overlay = getOverlay();
    expect(overlay).not.toBeNull();
    if (!overlay) {
      return;
    }

    const badge = overlay.shadowRoot?.querySelector(
      ".badge",
    ) as HTMLButtonElement | null;
    const panel = overlay.shadowRoot?.querySelector(".panel");
    expect(badge?.disabled).toBe(true);
    badge?.dispatchEvent(new Event("click"));

    overlay.setPayload(makePayload([{ severity: "error", message: "broken" }]));
    expect(badge?.disabled).toBe(false);
    expect(panel?.classList.contains("open")).toBe(true);
  });

  it("applies only valid string theme vars without interpolating into style", () => {
    inject({
      overlayConfig: {
        theme: {
          "--vite-plugin-stylelint-bg": undefined,
          "--vite-plugin-stylelint-error": "</style><script>alert(1)</script>",
          "--vite-plugin-stylelint-text": "#eeeeee",
        },
      },
    });
    const overlay = getOverlay();
    expect(overlay).not.toBeNull();
    if (!overlay) {
      return;
    }

    const style = overlay.shadowRoot?.querySelector("style");
    const root = overlay.shadowRoot?.querySelector(
      ".root",
    ) as HTMLDivElement | null;
    expect(style?.textContent).not.toContain("undefined");
    expect(style?.textContent).not.toContain("<script>");
    expect(root?.style.getPropertyValue("--vite-plugin-stylelint-bg")).toBe("");
    expect(root?.style.getPropertyValue("--vite-plugin-stylelint-text")).toBe(
      "#eeeeee",
    );
    expect(overlay.shadowRoot?.querySelector("script")).toBeNull();
  });

  it("closes an open panel on Escape and cleans up the keydown listener", () => {
    inject({ overlayConfig: { initialIsOpen: "error" } });
    const overlay = getOverlay();
    expect(overlay).not.toBeNull();
    if (!overlay) {
      return;
    }

    overlay.setPayload(makePayload([{ severity: "error", message: "broken" }]));
    const panel = overlay.shadowRoot?.querySelector(".panel");
    expect(panel?.classList.contains("open")).toBe(true);

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(panel?.classList.contains("open")).toBe(false);

    // Re-open, disconnect, and confirm Escape no longer toggles the panel.
    const badge = overlay.shadowRoot?.querySelector(".badge");
    badge?.dispatchEvent(new Event("click"));
    expect(panel?.classList.contains("open")).toBe(true);
    overlay.remove();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(panel?.classList.contains("open")).toBe(true);
  });

  it("omits .loc for messages with line <= 0", () => {
    inject({ overlayConfig: { initialIsOpen: true } });
    const overlay = getOverlay();
    expect(overlay).not.toBeNull();
    if (!overlay) {
      return;
    }

    overlay.setPayload({
      results: [
        {
          filePath: "/src/a.css",
          messages: [
            {
              line: 0,
              column: 0,
              severity: "error",
              ruleId: "invalidOption",
              message: "Unexpected option value",
            },
          ],
        },
      ],
    });
    const panel = overlay.shadowRoot?.querySelector(".panel");
    expect(panel?.querySelector(".loc")).toBeNull();
    expect(panel?.textContent).toContain("Unexpected option value");
  });

  it("keeps panel scroll position across payload updates", () => {
    inject({ overlayConfig: { initialIsOpen: true } });
    const overlay = getOverlay();
    expect(overlay).not.toBeNull();
    if (!overlay) {
      return;
    }
    const messages = Array.from({ length: 50 }, (_, index) => ({
      severity: "error" as const,
      message: `message ${index}`,
    }));
    overlay.setPayload(makePayload(messages));
    const panel = overlay.shadowRoot?.querySelector(
      ".panel",
    ) as HTMLDivElement | null;
    if (!panel) {
      throw new Error("overlay panel is missing");
    }
    let proto = Object.getPrototypeOf(panel) as object | null;
    let htmlDescriptor: PropertyDescriptor | undefined;
    while (proto) {
      htmlDescriptor = Object.getOwnPropertyDescriptor(proto, "innerHTML");
      if (htmlDescriptor) {
        break;
      }
      proto = Object.getPrototypeOf(proto) as object | null;
    }
    const getHtml = htmlDescriptor?.get;
    const setHtml = htmlDescriptor?.set;
    if (!(getHtml && setHtml)) {
      throw new Error("overlay panel has no innerHTML accessor");
    }
    // Browsers reset scrollTop when innerHTML replaces the content.
    Object.defineProperty(panel, "innerHTML", {
      configurable: true,
      get: () => getHtml.call(panel),
      set: (value: string) => {
        setHtml.call(panel, value);
        panel.scrollTop = 0;
      },
    });
    panel.scrollTop = 120;

    overlay.setPayload(makePayload(messages.slice(0, 40)));

    expect(panel.scrollTop).toBe(120);
  });

  it("falls back for null and invalid runtime configs", () => {
    expect(() => inject({ overlayConfig: null as never })).not.toThrow();
    const nullOverlay = getOverlay();
    nullOverlay?.setPayload(makePayload([{ severity: "error", message: "e" }]));
    expect(
      nullOverlay?.shadowRoot
        ?.querySelector(".panel")
        ?.classList.contains("open"),
    ).toBe(true);

    document.body.innerHTML = "";
    expect(() =>
      inject({
        overlayConfig: {
          initialIsOpen: "always",
          position: "invalid",
          theme: "invalid",
          zIndex: Number.NaN,
        } as never,
      }),
    ).not.toThrow();
    const invalidOverlay = getOverlay();
    invalidOverlay?.setPayload(
      makePayload([{ severity: "error", message: "e" }]),
    );
    expect(
      invalidOverlay?.shadowRoot
        ?.querySelector(".panel")
        ?.classList.contains("open"),
    ).toBe(true);
  });
});
