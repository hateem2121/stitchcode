import { describe, it, expect } from "vitest";
import { ICON_GALLERY, QUICK_ICON_COUNT } from "./iconGallery";
import { isSafeImageDataUri } from "./qr";

describe("iconGallery (offline bundled SVG icons)", () => {
  it("bundles exactly 20 unique offline icons with 6 quick-pick icons", () => {
    expect(ICON_GALLERY.length).toBe(20);
    expect(QUICK_ICON_COUNT).toBe(6);

    const ids = new Set(ICON_GALLERY.map((i) => i.id));
    expect(ids.size).toBe(20);
  });

  it("encodes every icon as a safe offline SVG data URL with explicit dimensions and zero external URLs", () => {
    for (const icon of ICON_GALLERY) {
      expect(icon.label.trim().length).toBeGreaterThan(0);
      expect(icon.dataUrl.startsWith("data:image/svg+xml,")).toBe(true);
      expect(isSafeImageDataUri(icon.dataUrl)).toBe(true);

      const decoded = decodeURIComponent(icon.dataUrl.slice("data:image/svg+xml,".length));
      expect(decoded).toContain('width="128"');
      expect(decoded).toContain('height="128"');
      expect(decoded).toContain('viewBox="0 0 128 128"');
      expect(decoded).not.toMatch(/https?:\/\/(?!www\.w3\.org\/2000\/svg)/i);
      expect(decoded).not.toMatch(/<script/i);
      expect(decoded).not.toMatch(/\bon\w+=/i);
    }
  });
});
