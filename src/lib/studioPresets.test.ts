import { describe, it, expect } from "vitest";
import { parseStudioQuery } from "./studioPresets";
import { DEFAULT_FORMS } from "./payloads";
import { DEFAULT_STYLE } from "./style";

describe("parseStudioQuery", () => {
  it("returns unmodified defaults when query string is empty", () => {
    const res = parseStudioQuery("");
    expect(res.preset).toBeNull();
    expect(res.substrate).toBe("white");
    expect(res.style).toEqual(DEFAULT_STYLE);
    expect(res.forms).toEqual(DEFAULT_FORMS);
  });

  it("applies hangtag preset with kraft substrate and Level H EC", () => {
    const res = parseStudioQuery("?preset=hangtag&substrate=kraft");
    expect(res.preset).toBe("hangtag");
    expect(res.substrate).toBe("kraft");
    expect(res.style.ec).toBe("H");
    expect(res.style.margin).toBe(4);
  });

  it("applies dpp preset with GS1 Digital Link example URL", () => {
    const res = parseStudioQuery("?preset=dpp");
    expect(res.preset).toBe("dpp");
    expect(res.substrate).toBe("white");
    expect(res.style.ec).toBe("H");
    expect(res.forms.url).toContain("/01/");
  });

  it("allows explicit substrate override independently of preset", () => {
    const res = parseStudioQuery("?substrate=nylon");
    expect(res.preset).toBeNull();
    expect(res.substrate).toBe("nylon");
    expect(res.style).toEqual(DEFAULT_STYLE);
  });

  it("ignores unknown preset and substrate values safely", () => {
    const res = parseStudioQuery("?preset=unknown&substrate=invalid");
    expect(res.preset).toBeNull();
    expect(res.substrate).toBe("white");
    expect(res.style).toEqual(DEFAULT_STYLE);
  });
});
