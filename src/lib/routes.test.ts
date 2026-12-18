import { describe, it, expect } from "vitest";
import { B2B_PAGES, b2bHrefFromRoot } from "./routes";
import { isStudioPresetId, isSubstrateId } from "./studioPresets";

describe("B2B route registry", () => {
  it("defines the four required B2B apparel manufacturing landing pages", () => {
    const slugs = B2B_PAGES.map((p) => p.slug);
    expect(slugs).toEqual([
      "sportswear-hangtag-qr",
      "garment-care-label-qr",
      "digital-product-passport-qr",
      "textile-substrate-qr-proofing",
    ]);
  });

  it("has unique titles, descriptions, paths, and valid presets/substrates", () => {
    const titles = new Set(B2B_PAGES.map((p) => p.title));
    const descriptions = new Set(B2B_PAGES.map((p) => p.description));
    const paths = new Set(B2B_PAGES.map((p) => p.path));

    expect(titles.size).toBe(B2B_PAGES.length);
    expect(descriptions.size).toBe(B2B_PAGES.length);
    expect(paths.size).toBe(B2B_PAGES.length);

    for (const page of B2B_PAGES) {
      expect(page.path).toBe(`/${page.slug}/`);
      expect(b2bHrefFromRoot(page.slug)).toBe(`./${page.slug}/`);
      expect(isStudioPresetId(page.preset)).toBe(true);
      expect(isSubstrateId(page.substrate)).toBe(true);
      expect(page.specs.length).toBeGreaterThanOrEqual(4);
      expect(page.faqs.length).toBeGreaterThanOrEqual(2);
    }
  });
});
