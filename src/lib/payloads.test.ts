import { describe, it, expect } from "vitest";
import {
  buildPayload,
  normalizeUrl,
  sanitizeText,
  validate,
  summarize,
  DEFAULT_FORMS,
  type FormState,
} from "./payloads";
import { SITE_URL } from "./site";

describe("payloads.ts", () => {
  describe("DEFAULT_FORMS", () => {
    it("uses the canonical SITE_URL instead of legacy qrsmith.studio", () => {
      expect(DEFAULT_FORMS.url).toBe(SITE_URL);
      expect(DEFAULT_FORMS.url).not.toContain("qrsmith.studio");
    });
  });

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

    it("should escape bare CR and CRLF in vCard fields without injecting lines", () => {
      const f: FormState = {
        ...baseForm,
        vcard: {
          firstName: "Ada\rX",
          lastName: "Lovelace\r\nY",
          org: "Acme\rNOTE:INJECTED_LINE",
          title: "Engineer\r\nNOTE:INJECTED_CRLF",
          phone: "+1 555 0100",
          email: "ada@acme.com\rNOTE:EMAIL",
          website: "https://acme.com/path\rNOTE:URL",
        },
      };
      const result = buildPayload("vcard", f);
      expect(result).not.toContain("\r");
      const lines = result.split("\n");
      expect(lines).toEqual([
        "BEGIN:VCARD",
        "VERSION:3.0",
        "N:Lovelace\\nY;Ada\\nX;;;",
        "FN:Ada\\nX Lovelace\\nY",
        "ORG:Acme\\nNOTE:INJECTED_LINE",
        "TITLE:Engineer\\nNOTE:INJECTED_CRLF",
        "TEL;TYPE=CELL:+15550100",
        "EMAIL:ada@acme.com\\nNOTE:EMAIL",
        "URL:https://acme.com/path\\nNOTE:URL",
        "END:VCARD",
      ]);
    });

    it("should preserve LF escaping, literal backslashes, and strip C0 control chars in vCard fields", () => {
      const f: FormState = {
        ...baseForm,
        vcard: {
          ...baseForm.vcard,
          firstName: "Ada",
          lastName: "Lovelace",
          org: "Line1\nLine2",
          title: "Literal\\r\\nText\u0000\u0007",
        },
      };
      const result = buildPayload("vcard", f);
      expect(result).toContain("ORG:Line1\\nLine2");
      expect(result).toContain("TITLE:Literal\\\\r\\\\nText");
      expect(result).not.toContain("\u0000");
      expect(result).not.toContain("\u0007");
    });

    it("should build Email payload", () => {
      const f: FormState = {
        ...baseForm,
        email: { to: "support@stitchcode.com", subject: "Help Needed", body: "Please check this." },
      };
      const result = buildPayload("email", f);
      expect(result).toBe("mailto:support@stitchcode.com?subject=Help%20Needed&body=Please%20check%20this.");
    });

    it("should preserve + subaddressing and @ in Email payload", () => {
      const f: FormState = {
        ...baseForm,
        email: { to: "user+tag@mail.sub.example.com", subject: "Hello", body: "World" },
      };
      const result = buildPayload("email", f);
      expect(result).toBe("mailto:user+tag@mail.sub.example.com?subject=Hello&body=World");
    });

    it("should percent-encode URI delimiters in Email recipient even if validate is bypassed", () => {
      const f: FormState = {
        ...baseForm,
        email: {
          to: "user@example.com?bcc=marker%40example.org&body=INJECTED_MARKER",
          subject: "Hello",
          body: "World",
        },
      };
      const payload = buildPayload("email", f);
      const parsed = new URL(payload);
      expect(parsed.searchParams.get("bcc")).toBeNull();
      expect(parsed.searchParams.get("subject")).toBe("Hello");
      expect(parsed.searchParams.get("body")).toBe("World");
    });

    it("should percent-encode fragment delimiter in Email recipient so subject and body are not truncated", () => {
      const f: FormState = {
        ...baseForm,
        email: {
          to: "user@example.com#frag",
          subject: "Hello",
          body: "World",
        },
      };
      const payload = buildPayload("email", f);
      const parsed = new URL(payload);
      expect(parsed.hash).toBe("");
      expect(parsed.searchParams.get("subject")).toBe("Hello");
      expect(parsed.searchParams.get("body")).toBe("World");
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

    it("should validate vCard website URLs consistently with URL validation", () => {
      const validVCard = {
        ...baseForm.vcard,
        firstName: "Ada",
        lastName: "Lovelace",
      };

      expect(validate("vcard", { ...baseForm, vcard: { ...validVCard, website: "" } })).toEqual([]);
      expect(validate("vcard", { ...baseForm, vcard: { ...validVCard, website: "   " } })).toEqual([]);
      expect(validate("vcard", { ...baseForm, vcard: { ...validVCard, website: "acme.com" } })).toEqual([]);
      expect(validate("vcard", { ...baseForm, vcard: { ...validVCard, website: "https://acme.com/about" } })).toEqual(
        [],
      );

      expect(
        validate("vcard", {
          ...baseForm,
          vcard: { ...validVCard, website: "https://acme.com\rNOTE:INJECTED" },
        }),
      ).toEqual(["The contact website doesn't parse as a valid URL"]);

      expect(
        validate("vcard", {
          ...baseForm,
          vcard: { ...validVCard, website: "https://acme.com/with space" },
        }),
      ).toEqual(["The contact website doesn't parse as a valid URL"]);

      expect(
        validate("vcard", {
          ...baseForm,
          vcard: { ...validVCard, website: "https://acme.com/\u0000bad" },
        }),
      ).toEqual(["The contact website doesn't parse as a valid URL"]);

      expect(
        validate("vcard", {
          ...baseForm,
          vcard: { ...validVCard, website: "javascript:alert(1)" },
        }),
      ).toEqual(["Website URLs start with http:// or https://"]);
    });

    it("should reject email recipients containing URI delimiters or control characters", () => {
      const maliciousRecipients = [
        "user@example.com?bcc=marker%40example.org&body=INJECTED_MARKER",
        "user@example.com#frag",
        "user?bcc=evil@example.com",
        "user&x=1@example.com",
        "user#frag@example.com",
        "user=1@example.com",
        "user%20@example.com",
        "user/path@example.com",
        "user\\path@example.com",
        "user\u0000@example.com",
        "user@example.com/path",
        "user@-example.com",
      ];

      for (const to of maliciousRecipients) {
        expect(
          validate("email", {
            ...baseForm,
            email: { to, subject: "Hello", body: "World" },
          }),
        ).toEqual(["Recipient isn't a valid email"]);
      }
    });

    it("should accept valid emails with + tags, dots, hyphens, and subdomains", () => {
      const validRecipients = [
        "user+tag@example.com",
        "first.last@mail.sub.example.co.uk",
        "dev_team-1@my-company.org",
        "a@b.co",
      ];

      for (const to of validRecipients) {
        expect(
          validate("email", {
            ...baseForm,
            email: { to, subject: "Hello", body: "World" },
          }),
        ).toEqual([]);
      }
    });

    it("reports capacity errors with byte limits across payload types", () => {
      const oversized = "a".repeat(1300);

      const textIssues = validate("text", { ...baseForm, text: oversized }, "H");
      expect(textIssues).toEqual([
        "Text exceeds the H level's maximum capacity (1273 bytes). Shorten the message or lower the Safety level.",
      ]);
      expect(validate("text", { ...baseForm, text: oversized }, "L")).toEqual([]);

      const wifiIssues = validate(
        "wifi",
        {
          ...baseForm,
          wifi: { ssid: oversized, password: "secret", encryption: "WPA", hidden: false },
        },
        "H",
      );
      expect(wifiIssues).toEqual([
        "WiFi credentials exceed the H level's maximum capacity (1273 bytes). Use shorter SSID/password or lower the Safety level.",
      ]);

      const vcardIssues = validate(
        "vcard",
        {
          ...baseForm,
          vcard: { ...baseForm.vcard, firstName: "Jane", org: oversized },
        },
        "H",
      );
      expect(vcardIssues).toEqual([
        "Contact card exceeds the H level's maximum capacity (1273 bytes). Remove some fields or lower the Safety level.",
      ]);

      const emailIssues = validate(
        "email",
        {
          ...baseForm,
          email: { to: "user@example.com", subject: "Hi", body: oversized },
        },
        "H",
      );
      expect(emailIssues).toEqual([
        "Email draft exceeds the H level's maximum capacity (1273 bytes). Shorten subject/body or lower the Safety level.",
      ]);

      const smsIssues = validate(
        "sms",
        {
          ...baseForm,
          sms: { number: "+1 (555) 123-4567", message: oversized },
        },
        "H",
      );
      expect(smsIssues).toEqual([
        "Message exceeds the H level's maximum capacity (1273 bytes). Shorten the text or lower the Safety level.",
      ]);

      const phoneIssues = validate("phone", { ...baseForm, phone: `+${"1".repeat(1300)}` }, "H");
      expect(phoneIssues).toEqual([
        "Phone number exceeds the H level's maximum capacity (1273 bytes). Shorten the number or lower the Safety level.",
      ]);
    });

    it("accumulates missing-field and capacity errors together for wifi", () => {
      const missingSsidAndTooLong = validate(
        "wifi",
        {
          ...baseForm,
          wifi: { ssid: "   ", password: "p".repeat(1300), encryption: "WPA", hidden: false },
        },
        "H",
      );
      expect(missingSsidAndTooLong).toEqual([
        "Network name (SSID) is required",
        "WiFi credentials exceed the H level's maximum capacity (1273 bytes). Use shorter SSID/password or lower the Safety level.",
      ]);

      const missingPasswordAndTooLong = validate(
        "wifi",
        {
          ...baseForm,
          wifi: { ssid: "s".repeat(1300), password: "", encryption: "WPA", hidden: false },
        },
        "H",
      );
      expect(missingPasswordAndTooLong).toEqual([
        "Password required for WPA / WEP",
        "WiFi credentials exceed the H level's maximum capacity (1273 bytes). Use shorter SSID/password or lower the Safety level.",
      ]);
    });

    it("validates phone digit counts for sms and phone payloads", () => {
      expect(validate("sms", { ...baseForm, sms: { number: "", message: "hi" } })).toEqual([
        "Enter a valid phone number",
      ]);
      expect(validate("sms", { ...baseForm, sms: { number: "+1-2", message: "hi" } })).toEqual([
        "Enter a valid phone number",
      ]);
      expect(validate("sms", { ...baseForm, sms: { number: "(91) 1", message: "hi" } })).toEqual(
        [],
      );

      expect(validate("phone", { ...baseForm, phone: "  " })).toEqual([
        "Enter a valid phone number",
      ]);
      expect(validate("phone", { ...baseForm, phone: "+12" })).toEqual([
        "Enter a valid phone number",
      ]);
      expect(validate("phone", { ...baseForm, phone: "+1 (555) 123-4567" })).toEqual([]);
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
});
