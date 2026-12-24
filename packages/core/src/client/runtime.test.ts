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
});
