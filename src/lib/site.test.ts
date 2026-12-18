import { describe, it, expect } from "vitest";
import { DEFAULT_SITE_URL, SITE_URL, normalizeSiteUrl, siteUrl } from "./site";

describe("site.ts", () => {
  describe("normalizeSiteUrl", () => {
    it("falls back to DEFAULT_SITE_URL when unset, empty, whitespace-only, or slash-only", () => {
      expect(normalizeSiteUrl(undefined)).toBe(DEFAULT_SITE_URL);
      expect(normalizeSiteUrl(null)).toBe(DEFAULT_SITE_URL);
      expect(normalizeSiteUrl("")).toBe(DEFAULT_SITE_URL);
      expect(normalizeSiteUrl("   \t\n  ")).toBe(DEFAULT_SITE_URL);
      expect(normalizeSiteUrl("///")).toBe(DEFAULT_SITE_URL);
    });

    it("normalizes trailing slashes to a single trailing slash", () => {
      expect(normalizeSiteUrl("https://example.com")).toBe(
        "https://example.com/",
      );
      expect(normalizeSiteUrl("https://example.com/")).toBe(
        "https://example.com/",
      );
      expect(normalizeSiteUrl("https://example.com///")).toBe(
        "https://example.com/",
      );
      expect(normalizeSiteUrl("  https://example.com/stitchcode  ")).toBe(
        "https://example.com/stitchcode/",
      );
      expect(normalizeSiteUrl("https://example.com/stitchcode///")).toBe(
        "https://example.com/stitchcode/",
      );
    });
  });

  describe("siteUrl", () => {
    it("returns the normalized base when path is empty", () => {
      expect(siteUrl("", "https://example.com")).toBe("https://example.com/");
      expect(siteUrl()).toBe(SITE_URL);
    });

    it("joins paths cleanly without double slashes", () => {
      expect(siteUrl("og-image.png", "https://example.com")).toBe(
        "https://example.com/og-image.png",
      );
      expect(siteUrl("/og-image.png", "https://example.com/")).toBe(
        "https://example.com/og-image.png",
      );
      expect(
        siteUrl("///field-manual?batch=2026", "https://example.com/app/"),
      ).toBe("https://example.com/app/field-manual?batch=2026");
    });
  });

  describe("SITE_URL", () => {
    it("defaults to the canonical GitHub Pages origin when VITE_SITE_URL is unset", () => {
      expect(SITE_URL).toBe(DEFAULT_SITE_URL);
    });
  });
});
