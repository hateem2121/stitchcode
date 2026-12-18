import { describe, it, expect } from "vitest";
import { DEFAULT_STYLE, buildAutoFixPatch, type StyleState } from "./style";

const MOCK_LOGO = "data:image/png;base64,iVBORw0KGgo=";

function makeStyle(overrides: Partial<StyleState> = {}): StyleState {
  return { ...DEFAULT_STYLE, ...overrides };
}

describe("buildAutoFixPatch", () => {
  it("returns empty patch and changes when all settings are healthy", () => {
    const res = buildAutoFixPatch(makeStyle(), false, 0);
    expect(res.patch).toEqual({});
    expect(res.changes).toEqual([]);
  });

  it("skips all logo fields when style.logo is null even if decode fails or inlay mode is selected", () => {
    const style = makeStyle({
      logo: null,
      logoMode: "inlay",
      ec: "L",
      logoScale: 0.6,
      logoFade: 0.1,
      logoBrightness: 1.0,
      logoContrast: 1.0,
      margin: 2,
    });

    const res = buildAutoFixPatch(style, true, 0.35);
    expect(res.patch).toEqual({ margin: 4 });
    expect(res.changes).toEqual(["border"]);
    expect(res.patch.logoFade).toBeUndefined();
    expect(res.patch.logoBrightness).toBeUndefined();
    expect(res.patch.logoContrast).toBeUndefined();
    expect(res.patch.logoScale).toBeUndefined();
    expect(res.patch.ec).toBeUndefined();
  });

  it("returns empty patch when style.logo is null, decode fails, and border/colours are valid", () => {
    const res = buildAutoFixPatch(makeStyle({ logo: null }), true, 0);
    expect(res.patch).toEqual({});
    expect(res.changes).toEqual([]);
  });

  it("fixes only margin when border is too thin", () => {
    const res = buildAutoFixPatch(makeStyle({ margin: 1 }), false, 0);
    expect(res.patch).toEqual({ margin: 4 });
    expect(res.changes).toEqual(["border"]);
  });

  it("resets fg and bg when colours are inverted (light on dark)", () => {
    const res = buildAutoFixPatch(
      makeStyle({ fg: "#ffffff", bg: "#1c1c1a" }),
      false,
      0,
    );
    expect(res.patch).toEqual({ fg: "#1c1c1a", bg: "#ffffff" });
    expect(res.changes).toEqual(["colours"]);
  });

  it("resets fg and bg when contrast is below 4.5", () => {
    const res = buildAutoFixPatch(
      makeStyle({ fg: "#999999", bg: "#ffffff" }),
      false,
      0,
    );
    expect(res.patch).toEqual({ fg: "#1c1c1a", bg: "#ffffff" });
    expect(res.changes).toEqual(["colours"]);
  });

  it("leaves stitch-mode logo sliders untouched when only margin or colours fail while decode passes", () => {
    const style = makeStyle({
      logo: MOCK_LOGO,
      logoMode: "stitch",
      logoFade: 0.1,
      logoBrightness: 1.0,
      logoContrast: 1.0,
      margin: 2,
      fg: "#ffffff",
      bg: "#1c1c1a",
    });

    const res = buildAutoFixPatch(style, false, 0.3);
    expect(res.patch).toEqual({ margin: 4, fg: "#1c1c1a", bg: "#ffffff" });
    expect(res.changes).toEqual(["border", "colours"]);
  });

  it("fixes inlay ec and logoScale when inlay check fails without touching tone sliders if decode passes", () => {
    const style = makeStyle({
      logo: MOCK_LOGO,
      logoMode: "inlay",
      ec: "Q",
      logoScale: 0.5,
      logoFade: 0.1,
      logoBrightness: 1.0,
      logoContrast: 1.0,
    });

    const res = buildAutoFixPatch(style, false, 0.3);
    expect(res.patch).toEqual({ ec: "H", logoScale: 0.4 });
    expect(res.changes).toEqual(["safety level", "picture size"]);
  });

  it("nudges picture tone sliders when logo exists and decode fails", () => {
    const style = makeStyle({
      logo: MOCK_LOGO,
      logoMode: "stitch",
      logoFade: 0.2,
      logoBrightness: 1.1,
      logoContrast: 1.0,
    });

    const res = buildAutoFixPatch(style, true, 0.2);
    expect(res.patch).toEqual({
      logoFade: 0.4,
      logoBrightness: 1.5,
      logoContrast: 1.3,
    });
    expect(res.changes).toEqual(["picture settings"]);
  });

  it("omits picture tone sliders that are already at or above safe floors on decode failure", () => {
    const style = makeStyle({
      logo: MOCK_LOGO,
      logoMode: "stitch",
      logoFade: 0.5,
      logoBrightness: 1.6,
      logoContrast: 1.4,
    });

    const res = buildAutoFixPatch(style, true, 0.2);
    expect(res.patch).toEqual({});
    expect(res.changes).toEqual([]);
  });
});
