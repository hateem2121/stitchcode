import { describe, it, expect } from "vitest";
import {
  buildPayload,
  buildGs1DigitalLink,
  formatGs1Expiry,
  gs1CheckDigit,
  normalizeGtin14,
  normalizeUrl,
  sanitizeText,
  suggestCleanGs1Domain,
  validate,
  validateFields,
  validateGs1Domain,
  validateGs1Fields,
  summarize,
  DEFAULT_FORMS,
  DEFAULT_STARTER_URL,
  type FormState,
} from "./payloads";

describe("payloads.ts", () => {
  describe("DEFAULT_FORMS", () => {
    it("uses the live GitHub starter URL instead of broken 404 or legacy qrsmith.studio", () => {
      expect(DEFAULT_FORMS.url).toBe(DEFAULT_STARTER_URL);
      expect(DEFAULT_FORMS.url).toBe("https://github.com/RUN-APPAREL/stitchcode");
      expect(DEFAULT_FORMS.url).not.toContain("qrsmith.studio");
      expect(DEFAULT_FORMS.gs1.domain).toBe("id.example.com");
    });
  });

  describe("normalizeUrl", () => {
    it("should prepend https:// to bare domains including host:port", () => {
      expect(normalizeUrl("example.com")).toBe("https://example.com");
      expect(normalizeUrl("sub.domain.org/path?q=1")).toBe("https://sub.domain.org/path?q=1");
      expect(normalizeUrl("localhost:3000")).toBe("https://localhost:3000");
      expect(normalizeUrl("example.com:8080/tag")).toBe("https://example.com:8080/tag");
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

    it("should build WiFi payload with WPA3/SAE and strip control chars", () => {
      const f: FormState = {
        ...baseForm,
        wifi: { ssid: "Studio\u0007WiFi", password: "wpa3-pass\u0000", encryption: "SAE", hidden: false },
      };
      expect(buildPayload("wifi", f)).toBe("WIFI:T:SAE;S:StudioWiFi;P:wpa3-pass;;");
    });

    it("should preserve semicolons and commas inside vCard URLs and sanitize extra plus signs in phone", () => {
      const f: FormState = {
        ...baseForm,
        vcard: {
          ...baseForm.vcard,
          firstName: "Ada",
          lastName: "Lovelace",
          phone: "+44 +20 7946 0000",
          website: "https://example.com/a;b,c",
        },
      };
      const result = buildPayload("vcard", f);
      expect(result).toContain("URL:https://example.com/a;b,c");
      expect(result).toContain("TEL;TYPE=CELL:+442079460000");
    });

    it("should preserve multiline newlines in Email body as percent-encoded CRLF", () => {
      const f: FormState = {
        ...baseForm,
        email: { to: "hello@studio.co", subject: "Quote", body: "Line 1\nLine 2\r\nLine 3" },
      };
      expect(buildPayload("email", f)).toBe(
        "mailto:hello@studio.co?subject=Quote&body=Line%201%0D%0ALine%202%0D%0ALine%203",
      );
    });

    it("should strip control chars in SMS and extra plus signs in Phone", () => {
      expect(
        buildPayload("sms", { ...baseForm, sms: { number: "+1+555-1234", message: "Hi\u0000!" } }),
      ).toBe("SMSTO:+15551234:Hi!");
      expect(buildPayload("phone", { ...baseForm, phone: "+1 +800 555" })).toBe("tel:+1800555");
    });

    it("should reject control-char-only text and SSIDs over 32 UTF-8 bytes", () => {
      expect(validate("text", { ...baseForm, text: "\u0007\u0000" })).toEqual([
        "Type something to encode",
      ]);
      expect(
        validate("wifi", {
          ...baseForm,
          wifi: { ssid: "A".repeat(33), password: "secret", encryption: "WPA", hidden: false },
        }),
      ).toEqual(["Network name (SSID) must be 32 bytes or fewer"]);
    });

    it("should validate GS1 CSET 82 characters on variant, lot, and serial", () => {
      const res = validateGs1Fields({
        domain: "id.example.com",
        gtin: "9506000134352",
        cpv: "BAD\u00E9",
        lot: "LOT#1",
        serial: "SN\\1",
        expiry: "",
      });
      expect(res["gs1.cpv"]).toMatch(/GS1 CSET 82/i);
      expect(res["gs1.lot"]).toMatch(/GS1 CSET 82/i);
      expect(res["gs1.serial"]).toMatch(/GS1 CSET 82/i);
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
  });

  describe("validateFields & defaults", () => {
    const baseForm: FormState = { ...DEFAULT_FORMS };

    it("returns field-keyed errors across all seven QR types", () => {
      expect(validateFields("url", { ...baseForm, url: "" }).fields).toEqual({
        url: "Enter a destination URL",
      });
      expect(validateFields("text", { ...baseForm, text: "" }).fields).toEqual({
        text: "Type something to encode",
      });
      expect(validateFields("wifi", baseForm).fields).toEqual({
        "wifi.ssid": "Network name (SSID) is required",
        "wifi.password": "Password required for WPA / WEP",
      });
      expect(
        validateFields("vcard", {
          ...baseForm,
          vcard: { ...baseForm.vcard, email: "bad-email", website: "javascript:alert(1)" },
        }).fields,
      ).toEqual({
        "vcard.firstName": "Add at least a first or last name",
        "vcard.email": "The contact email looks invalid",
        "vcard.website": "Website URLs start with http:// or https://",
      });
      expect(validateFields("email", baseForm).fields).toEqual({
        "email.to": "Recipient address is required",
      });
      expect(validateFields("sms", baseForm).fields).toEqual({
        "sms.number": "Enter a valid phone number",
      });
      expect(validateFields("phone", baseForm).fields).toEqual({
        phone: "Enter a valid phone number",
      });
    });

    it("places capacity issues in form-level errors", () => {
      const long = `https://example.com/${"a".repeat(1260)}`;
      const res = validateFields("url", { ...baseForm, url: long }, "H");
      expect(res.fields).toEqual({});
      expect(res.form).toHaveLength(1);
      expect(res.form[0]).toContain("H level's maximum capacity");
      expect(res.errors).toEqual(res.form);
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
        expect(res.reason).toContain("2");
      }
      const issues = validate("gs1", {
        ...DEFAULT_FORMS,
        gs1: {
          domain: "id.example.com",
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
        domain: "id.example.com/",
        gtin: "9506000134352",
        cpv: "V2",
        lot: "LOT 42",
        serial: "SN/001",
        expiry: "2027-12-31",
      });
      expect(uri).toBe(
        "https://id.example.com/01/09506000134352/22/V2/10/LOT%2042/21/SN%2F001?17=271231",
      );
      expect(
        buildPayload("gs1", {
          ...DEFAULT_FORMS,
          gs1: {
            domain: "id.example.com",
            gtin: "9506000134352",
            cpv: "",
            lot: "BATCH-A",
            serial: "",
            expiry: "",
          },
        }),
      ).toBe("https://id.example.com/01/09506000134352/10/BATCH-A");
    });

    it("enforces strict calendar validation in formatGs1Expiry including leap years", () => {
      expect(formatGs1Expiry("2027-12-31")).toBe("271231");
      expect(formatGs1Expiry("271231")).toBe("271231");
      expect(formatGs1Expiry("2028-02-29")).toBe("280229");
      expect(formatGs1Expiry("280229")).toBe("280229");
      expect(formatGs1Expiry("2000-02-29")).toBe("000229");

      // Impossible calendar dates must be rejected
      expect(formatGs1Expiry("2027-99-99")).toBe("");
      expect(formatGs1Expiry("2027-02-30")).toBe("");
      expect(formatGs1Expiry("271399")).toBe("");
      expect(formatGs1Expiry("2027-02-29")).toBe("");
      expect(formatGs1Expiry("270229")).toBe("");
      expect(formatGs1Expiry("2027-04-31")).toBe("");
      expect(formatGs1Expiry("1900-02-29")).toBe("");
      expect(formatGs1Expiry("2027-00-15")).toBe("");
      expect(formatGs1Expiry("2027-01-00")).toBe("");

      // validateFields flags impossible dates with a plain-language error
      for (const badDate of ["2027-99-99", "2027-02-30", "271399"]) {
        const res = validateFields("gs1", {
          ...DEFAULT_FORMS,
          gs1: {
            domain: "id.example.com",
            gtin: "9506000134352",
            cpv: "",
            lot: "",
            serial: "",
            expiry: badDate,
          },
        });
        expect(res.fields["gs1.expiry"]).toMatch(/valid calendar date/i);
      }

      // Leap-year dates pass validation and format as ?17=280229
      for (const goodDate of ["2028-02-29", "280229"]) {
        const gs1 = {
          domain: "id.example.com",
          gtin: "9506000134352",
          cpv: "",
          lot: "",
          serial: "",
          expiry: goodDate,
        };
        expect(validateFields("gs1", { ...DEFAULT_FORMS, gs1 }).errors).toEqual([]);
        expect(buildGs1DigitalLink(gs1)).toBe("https://id.example.com/01/09506000134352?17=280229");
      }
    });

    it("validates GS1 brand website domains with plain-language messages", () => {
      expect(validateGs1Domain("id.example.com")).toBeNull();
      expect(validateGs1Domain("https://id.runapparel.com")).toBeNull();
      expect(validateGs1Domain("id.example.com/resolver")).toBeNull();
      expect(validateGs1Domain("https://id.example.com/resolver/v2/")).toBeNull();
      expect(validateGs1Domain("example.xn--p1ai")).toBeNull();

      expect(validateGs1Domain("")).toMatch(/brand website domain/i);
      expect(validateGs1Domain("   ")).toMatch(/brand website domain/i);
      expect(validateGs1Domain("not a domain")).toMatch(/valid website domain/i);
      expect(validateGs1Domain("javascript:alert(1)")).toMatch(/valid website domain/i);

      // Query strings, hash fragments, credentials, and dotless/invalid hosts
      expect(validateGs1Domain("id.example.com/foo?bar=1")).toBe(
        "Remove the query string (?bar=1) from your brand domain.",
      );
      expect(validateGs1Domain("id.example.com?")).toMatch(/query string/i);
      expect(validateGs1Domain("id.example.com#frag")).toBe(
        "Remove the hash fragment (#frag) from your brand domain.",
      );
      expect(validateGs1Domain("id.example.com#")).toMatch(/hash fragment/i);
      expect(validateGs1Domain("id.example.com/foo?bar=1#frag")).toMatch(
        /query string and hash fragment/i,
      );
      expect(validateGs1Domain("https://user:pass@id.example.com/foo")).toMatch(
        /username or password/i,
      );
      expect(validateGs1Domain("user@id.example.com/foo")).toMatch(
        /username or password/i,
      );
      expect(validateGs1Domain("mailto:user@example.com")).toMatch(/valid website domain/i);
      expect(validateGs1Domain("notadomain")).toMatch(/full domain name with a dot/i);
      expect(validateGs1Domain("localhost")).toMatch(/full domain name with a dot/i);
      expect(validateGs1Domain("notadomain?bar=1")).toMatch(/full domain name with a dot/i);
      expect(validateGs1Domain("127.0.0.1")).toMatch(/valid website domain/i);
      expect(validateGs1Domain("-bad.example.com")).toMatch(/valid website domain/i);
      expect(validateGs1Domain("example.1")).toMatch(/valid website domain/i);
    });

    it("suggests clean GS1 base domains only for fixable multi-label hosts", () => {
      expect(suggestCleanGs1Domain("id.example.com/foo?bar=1")).toBe("id.example.com/foo");
      expect(suggestCleanGs1Domain("id.example.com#frag")).toBe("id.example.com");
      expect(suggestCleanGs1Domain("https://brand.com/products?ref=qr")).toBe(
        "https://brand.com/products",
      );
      expect(suggestCleanGs1Domain("http://brand.com/resolver/?a=1#top")).toBe(
        "http://brand.com/resolver",
      );
      expect(suggestCleanGs1Domain("https://user:pass@id.example.com/foo?bar=1")).toBe(
        "https://id.example.com/foo",
      );
      expect(suggestCleanGs1Domain("user@id.example.com/resolver")).toBe(
        "id.example.com/resolver",
      );

      // Already valid or unfixable inputs return null
      expect(suggestCleanGs1Domain("id.example.com")).toBeNull();
      expect(suggestCleanGs1Domain("id.example.com/resolver")).toBeNull();
      expect(suggestCleanGs1Domain("notadomain")).toBeNull();
      expect(suggestCleanGs1Domain("notadomain?bar=1")).toBeNull();
      expect(suggestCleanGs1Domain("")).toBeNull();
      expect(suggestCleanGs1Domain("javascript:alert(1)")).toBeNull();
    });

    it("hardens buildGs1DigitalLink to return empty string for invalid GS1 domains while preserving valid path prefixes", () => {
      const baseGs1 = {
        domain: "id.example.com/resolver",
        gtin: "9506000134352",
        cpv: "",
        lot: "LOT42",
        serial: "",
        expiry: "",
      };
      expect(buildGs1DigitalLink(baseGs1)).toBe(
        "https://id.example.com/resolver/01/09506000134352/10/LOT42",
      );
      expect(buildGs1DigitalLink({ ...baseGs1, domain: "id.example.com/foo?bar=1" })).toBe("");
      expect(buildGs1DigitalLink({ ...baseGs1, domain: "id.example.com#frag" })).toBe("");
      expect(buildGs1DigitalLink({ ...baseGs1, domain: "user:pass@id.example.com" })).toBe("");
      expect(buildGs1DigitalLink({ ...baseGs1, domain: "notadomain" })).toBe("");
    });

    it("validates all six GS1 fields in fixed priority order via validateGs1Fields and matches validateFields", () => {
      const valid = {
        domain: "id.example.com",
        gtin: "9506000134352",
        cpv: "a".repeat(20),
        lot: "b".repeat(20),
        serial: "c".repeat(20),
        expiry: "2028-02-29",
      };
      expect(validateGs1Fields(valid)).toEqual({});
      expect(validateFields("gs1", { ...DEFAULT_FORMS, gs1: valid }).fields).toEqual({});

      const allInvalid = {
        domain: "not a domain",
        gtin: "9506000134359",
        cpv: "a".repeat(21),
        lot: "b".repeat(21),
        serial: "c".repeat(21),
        expiry: "2027-02-30",
      };
      const errors = validateGs1Fields(allInvalid);
      expect(Object.keys(errors)).toEqual([
        "gs1.domain",
        "gs1.gtin",
        "gs1.cpv",
        "gs1.lot",
        "gs1.serial",
        "gs1.expiry",
      ]);
      expect(errors).toEqual({
        "gs1.domain": "Enter a valid website domain (e.g. id.example.com)",
        "gs1.gtin": "Last barcode digit doesn't match — it should be 2, not 9",
        "gs1.cpv": "Product variant must be 20 characters or fewer",
        "gs1.lot": "Batch or lot number must be 20 characters or fewer",
        "gs1.serial": "Serial number must be 20 characters or fewer",
        "gs1.expiry": "Enter a valid calendar date as YYYY-MM-DD or YYMMDD (for example, 2027-12-31)",
      });
      expect(validateFields("gs1", { ...DEFAULT_FORMS, gs1: allInvalid }).fields).toEqual(errors);
    });

    it("preserves QR byte-capacity check in validateFields when all GS1 fields are valid", () => {
      const longDomain = `https://example.com/${"a".repeat(1260)}`;
      const res = validateFields(
        "gs1",
        {
          ...DEFAULT_FORMS,
          gs1: {
            domain: longDomain,
            gtin: "9506000134352",
            cpv: "",
            lot: "",
            serial: "",
            expiry: "",
          },
        },
        "H",
      );
      expect(res.fields).toEqual({});
      expect(res.form).toEqual(["Product link exceeds the H level's maximum capacity (1273 bytes)."]);
    });
  });
});
