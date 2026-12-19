import { describe, it, expect } from "vitest";
import {
  buildPayload,
  buildGs1DigitalLink,
  gs1CheckDigit,
  normalizeGtin14,
  normalizeUrl,
  sanitizeText,
  validate,
  summarize,
  DEFAULT_FORMS,
  type FormState,
} from "./payloads";

describe("payloads.ts", () => {
  describe("normalizeUrl", () => {
    it("should prepend https:// to bare domains", () => {
      expect(normalizeUrl("example.com")).toBe("https://example.com");
      expect(normalizeUrl("sub.domain.org/path?q=1")).toBe("https://sub.domain.org/path?q=1");
    });

    it("should preserve valid http and https URLs", () => {
      expect(normalizeUrl("http://example.com")).toBe("http://example.com");
      expect(normalizeUrl("https://secure.example.com/test")).toBe("https://secure.example.com/test");
    });

    it("should reject dangerous protocols", () => {
      expect(normalizeUrl("javascript:alert(1)")).toBe("");
      expect(normalizeUrl("data:text/html,<h1>hi</h1>")).toBe("");
      expect(normalizeUrl("vbscript:msgbox(1)")).toBe("");
      expect(normalizeUrl("file:///etc/passwd")).toBe("");
    });

    it("should return empty string for blank input", () => {
      expect(normalizeUrl("   ")).toBe("");
      expect(normalizeUrl("")).toBe("");
    });
  });

  describe("sanitizeText", () => {
    it("should strip control characters", () => {
      expect(sanitizeText("Hello\u0000World\u0007!")).toBe("HelloWorld!");
      expect(sanitizeText("Normal Text 123")).toBe("Normal Text 123");
    });
  });

  describe("buildPayload", () => {
    const baseForm: FormState = { ...DEFAULT_FORMS };

    it("should build URL payload", () => {
      const f = { ...baseForm, url: "RUN-APPAREL.github.io/stitchcode" };
      expect(buildPayload("url", f)).toBe("https://RUN-APPAREL.github.io/stitchcode");
    });

    it("should build Text payload", () => {
      const f = { ...baseForm, text: "Sample text payload" };
      expect(buildPayload("text", f)).toBe("Sample text payload");
    });

    it("should build WiFi payload with WPA", () => {
      const f: FormState = {
        ...baseForm,
        wifi: { ssid: "MyOffice;Net", password: 'sec"ret:123', encryption: "WPA", hidden: true },
      };
      const result = buildPayload("wifi", f);
      expect(result).toBe('WIFI:T:WPA;S:MyOffice\\;Net;P:sec\\"ret\\:123;H:true;;');
    });

    it("should build WiFi payload with nopass", () => {
      const f: FormState = {
        ...baseForm,
        wifi: { ssid: "OpenWiFi", password: "", encryption: "nopass", hidden: false },
      };
      const result = buildPayload("wifi", f);
      expect(result).toBe("WIFI:T:nopass;S:OpenWiFi;;");
    });

    it("should build vCard payload with properly escaped fields", () => {
      const f: FormState = {
        ...baseForm,
        vcard: {
          firstName: "Jane",
          lastName: "Doe",
          org: "Acme, Inc.",
          title: "Lead Engineer",
          phone: "+1 (555) 019-2834",
          email: "jane@acme.com",
          website: "acme.com",
        },
      };
      const result = buildPayload("vcard", f);
      expect(result).toContain("BEGIN:VCARD");
      expect(result).toContain("VERSION:3.0");
      expect(result).toContain("N:Doe;Jane;;;");
      expect(result).toContain("FN:Jane Doe");
      expect(result).toContain("ORG:Acme\\, Inc.");
      expect(result).toContain("TEL;TYPE=CELL:+15550192834");
      expect(result).toContain("EMAIL:jane@acme.com");
      expect(result).toContain("URL:https://acme.com");
      expect(result).toContain("END:VCARD");
    });

    it("should build Email payload", () => {
      const f: FormState = {
        ...baseForm,
        email: { to: "support@stitchcode.com", subject: "Help Needed", body: "Please check this." },
      };
      const result = buildPayload("email", f);
      expect(result).toBe("mailto:support@stitchcode.com?subject=Help%20Needed&body=Please%20check%20this.");
    });

    it("should build SMS payload (raw message, de-facto SMSTO convention)", () => {
      const f: FormState = {
        ...baseForm,
        sms: { number: "+1 (555) 123-4567", message: "Meeting at 5" },
      };
      const result = buildPayload("sms", f);
      expect(result).toBe("SMSTO:+15551234567:Meeting at 5");
    });

    it("should build Phone payload", () => {
      const f: FormState = { ...baseForm, phone: "+1 (800) 555-0199" };
      expect(buildPayload("phone", f)).toBe("tel:+18005550199");
    });
  });

  describe("validate", () => {
    const baseForm: FormState = { ...DEFAULT_FORMS };

    it("should validate empty URL", () => {
      expect(validate("url", { ...baseForm, url: "" })).toEqual(["Enter a destination URL"]);
    });

    it("should validate URL with spaces as invalid", () => {
      expect(validate("url", { ...baseForm, url: "not a valid url" })).toEqual([
        "That doesn't parse as a valid URL",
      ]);
    });

    it("should reject non-http schemes", () => {
      expect(validate("url", { ...baseForm, url: "javascript:alert(1)" })).toEqual([
        "URLs start with http:// or https://",
      ]);
    });

    it("should accept localhost and single-label hosts", () => {
      expect(validate("url", { ...baseForm, url: "http://localhost:3000" })).toEqual([]);
      expect(validate("url", { ...baseForm, url: "http://intranet/printqueue" })).toEqual([]);
    });

    it("checks capacity against the SELECTED EC level", () => {
      // 1280 bytes: fits at L (2953) but exceeds H (1273)
      const long = `https://example.com/${"a".repeat(1260)}`;
      expect(validate("url", { ...baseForm, url: long }, "L")).toEqual([]);
      const issues = validate("url", { ...baseForm, url: long }, "H");
      expect(issues[0]).toContain("H level's maximum capacity");
    });

    it("should validate valid URL", () => {
      expect(validate("url", { ...baseForm, url: "https://example.com" })).toEqual([]);
    });

    it("should validate empty text", () => {
      expect(validate("text", { ...baseForm, text: "" })).toEqual(["Type something to encode"]);
    });

    it("should validate missing WiFi password when encrypted", () => {
      expect(
        validate("wifi", {
          ...baseForm,
          wifi: { ssid: "Net", password: "", encryption: "WPA", hidden: false },
        }),
      ).toEqual(["Password required for WPA / WEP"]);
    });

    it("should validate email format", () => {
      expect(
        validate("email", {
          ...baseForm,
          email: { to: "invalid-email", subject: "", body: "" },
        }),
      ).toEqual(["Recipient isn't a valid email"]);
    });
  });

  describe("summarize", () => {
    const baseForm: FormState = { ...DEFAULT_FORMS };

    it("should summarize each payload type", () => {
      expect(summarize("url", { ...baseForm, url: "example.com" })).toBe("https://example.com");
      expect(summarize("text", { ...baseForm, text: "Sample text" })).toBe("Sample text");
      expect(summarize("wifi", { ...baseForm, wifi: { ...baseForm.wifi, ssid: "HomeNet" } })).toBe("HomeNet");
      expect(
        summarize("vcard", {
          ...baseForm,
          vcard: { ...baseForm.vcard, firstName: "Alice", lastName: "Smith" },
        }),
      ).toBe("Alice Smith");
      expect(summarize("email", { ...baseForm, email: { ...baseForm.email, to: "a@b.com" } })).toBe("a@b.com");
      expect(summarize("sms", { ...baseForm, sms: { ...baseForm.sms, number: "1234567" } })).toBe("1234567");
      expect(summarize("phone", { ...baseForm, phone: "+123456" })).toBe("+123456");
    });
  });

  describe("GS1 Digital Link 1.6/1.7", () => {
    it("computes GS1 Mod-10 check digits and pads GTIN-8/12/13/14 to 14 digits", () => {
      expect(gs1CheckDigit("950600013435")).toBe(2);
      expect(normalizeGtin14("9638-5074")).toEqual({ ok: true, gtin14: "00000096385074" });
      expect(normalizeGtin14("036000291452")).toEqual({ ok: true, gtin14: "00036000291452" });
      expect(normalizeGtin14("9506000134352")).toEqual({ ok: true, gtin14: "09506000134352" });
      expect(normalizeGtin14("10614141000415")).toEqual({ ok: true, gtin14: "10614141000415" });
    });

    it("rejects invalid GTIN check digits and reports the expected check digit", () => {
      const res = normalizeGtin14("9506000134359");
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.expectedCheckDigit).toBe(2);
        expect(res.reason).toContain("2");
      }
      const issues = validate("gs1", {
        ...DEFAULT_FORMS,
        gs1: {
          domain: "id.runapparel.com",
          gtin: "9506000134359",
          cpv: "",
          lot: "",
          serial: "",
          expiry: "",
        },
      });
      expect(issues[0]).toContain("2");
    });

    it("builds GS1 Digital Link URI with strict 01 -> 22 -> 10 -> 21 -> ?17= order", () => {
      const uri = buildGs1DigitalLink({
        domain: "id.runapparel.com/",
        gtin: "9506000134352",
        cpv: "V2",
        lot: "LOT 42",
        serial: "SN/001",
        expiry: "2027-12-31",
      });
      expect(uri).toBe(
        "https://id.runapparel.com/01/09506000134352/22/V2/10/LOT%2042/21/SN%2F001?17=271231",
      );
      expect(
        buildPayload("gs1", {
          ...DEFAULT_FORMS,
          gs1: {
            domain: "id.runapparel.com",
            gtin: "9506000134352",
            cpv: "",
            lot: "BATCH-A",
            serial: "",
            expiry: "",
          },
        }),
      ).toBe("https://id.runapparel.com/01/09506000134352/10/BATCH-A");
    });
  });
});
