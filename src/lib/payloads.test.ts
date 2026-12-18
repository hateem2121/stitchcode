import { describe, it, expect } from "vitest";
import {
  buildPayload,
  icalEscape,
  mergeFormsWithDefaults,
  normalizeUrl,
  parseLocationInput,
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

    it("should build timed RFC 5545 VEVENT payload with proper escaping", () => {
      const f: FormState = {
        ...baseForm,
        event: {
          title: "Design, Code; & Coffee\\Tea",
          location: "Room 4, Building B; Floor 2",
          description: "Line 1\nLine 2\u0007 with bell",
          start: "2026-07-18T18:00",
          end: "2026-07-18T21:30",
          allDay: false,
        },
      };
      const result = buildPayload("event", f);
      expect(result).toContain("BEGIN:VCALENDAR");
      expect(result).toContain("VERSION:2.0");
      expect(result).toContain("BEGIN:VEVENT");
      expect(result).toContain("SUMMARY:Design\\, Code\\; & Coffee\\\\Tea");
      expect(result).toContain("DTSTART:20260718T180000");
      expect(result).toContain("DTEND:20260718T213000");
      expect(result).toContain("LOCATION:Room 4\\, Building B\\; Floor 2");
      expect(result).toContain("DESCRIPTION:Line 1\\nLine 2 with bell");
      expect(result).toContain("END:VEVENT");
      expect(result).toContain("END:VCALENDAR");
    });

    it("should build all-day RFC 5545 VEVENT payload with exclusive DTEND", () => {
      const f: FormState = {
        ...baseForm,
        event: {
          title: "Maker Faire",
          location: "Fairgrounds",
          description: "",
          start: "2026-08-31",
          end: "2026-08-31",
          allDay: true,
        },
      };
      const result = buildPayload("event", f);
      expect(result).toContain("DTSTART;VALUE=DATE:20260831");
      expect(result).toContain("DTEND;VALUE=DATE:20260901");
      expect(result).not.toContain("DESCRIPTION:");
    });

    it("should build Location geo: URI with and without label", () => {
      const bare: FormState = {
        ...baseForm,
        location: { lat: "37.7749", lng: "-122.4194", label: "", format: "geo" },
      };
      expect(buildPayload("location", bare)).toBe("geo:37.7749,-122.4194");

      const labeled: FormState = {
        ...baseForm,
        location: {
          lat: "37.7749",
          lng: "-122.4194",
          label: "Civic Center\u0000 Plaza",
          format: "geo",
        },
      };
      expect(buildPayload("location", labeled)).toBe(
        "geo:37.7749,-122.4194?q=37.7749,-122.4194(Civic%20Center%20Plaza)",
      );
    });

    it("should build Location universal HTTPS map URL", () => {
      const bare: FormState = {
        ...baseForm,
        location: { lat: "51.5074", lng: "-0.1278", label: "", format: "maps" },
      };
      expect(buildPayload("location", bare)).toBe("https://maps.google.com/?q=51.5074,-0.1278");

      const labeled: FormState = {
        ...baseForm,
        location: { lat: "51.5074", lng: "-0.1278", label: "Big Ben", format: "maps" },
      };
      expect(buildPayload("location", labeled)).toBe(
        "https://maps.google.com/?q=51.5074,-0.1278(Big%20Ben)",
      );
    });

    it("should return empty payload for invalid Location coordinates", () => {
      const bad: FormState = {
        ...baseForm,
        location: { lat: "95", lng: "10", label: "", format: "geo" },
      };
      expect(buildPayload("location", bad)).toBe("");
    });
  });

  describe("icalEscape", () => {
    it("should escape backslashes, commas, semicolons, newlines, and strip control chars", () => {
      expect(icalEscape("a\\b,c;d\r\ne\u0000f")).toBe("a\\\\b\\,c\\;d\\nef");
    });
  });

  describe("parseLocationInput", () => {
    it("should parse plain comma or space separated coordinates", () => {
      expect(parseLocationInput("37.7749, -122.4194")).toEqual({
        lat: "37.7749",
        lng: "-122.4194",
      });
      expect(parseLocationInput("-33.8688 151.2093")).toEqual({
        lat: "-33.8688",
        lng: "151.2093",
      });
    });

    it("should parse geo: URIs with optional label", () => {
      expect(parseLocationInput("geo:48.8584,2.2945?q=48.8584,2.2945(Eiffel%20Tower)")).toEqual({
        lat: "48.8584",
        lng: "2.2945",
        label: "Eiffel Tower",
      });
    });

    it("should parse Google Maps, Apple Maps, and OpenStreetMap URLs offline", () => {
      expect(
        parseLocationInput("https://maps.google.com/?q=37.7749,-122.4194"),
      ).toEqual({ lat: "37.7749", lng: "-122.4194" });

      expect(
        parseLocationInput(
          "https://www.google.com/maps/place/Golden+Gate/@37.8199,-122.4783,15z/data=!3d37.819929!4d-122.478255",
        ),
      ).toEqual({ lat: "37.819929", lng: "-122.478255", label: "Golden Gate" });

      expect(
        parseLocationInput("https://maps.apple.com/?ll=35.6762,139.6503&q=Tokyo"),
      ).toEqual({ lat: "35.6762", lng: "139.6503", label: "Tokyo" });

      expect(
        parseLocationInput("https://www.openstreetmap.org/#map=16/51.5007/-0.1246"),
      ).toEqual({ lat: "51.5007", lng: "-0.1246" });

      expect(
        parseLocationInput("https://www.openstreetmap.org/?mlat=40.7128&mlon=-74.006"),
      ).toEqual({ lat: "40.7128", lng: "-74.006" });
    });

    it("should reject out-of-range coordinates and unsafe protocols", () => {
      expect(parseLocationInput("91, 0")).toBeNull();
      expect(parseLocationInput("0, -181")).toBeNull();
      expect(parseLocationInput("javascript:alert(1)")).toBeNull();
      expect(parseLocationInput("not coordinates")).toBeNull();
    });
  });

  describe("mergeFormsWithDefaults", () => {
    it("should populate missing event and location keys from legacy 7-type forms", () => {
      const legacy = {
        url: "https://old.example.com",
        text: "hi",
        wifi: { ssid: "OldNet", password: "secret", encryption: "WPA" as const, hidden: false },
        vcard: { ...DEFAULT_FORMS.vcard, firstName: "Ada" },
        email: { to: "a@b.com", subject: "", body: "" },
        sms: { number: "12345", message: "" },
        phone: "+15551234",
      };
      const merged = mergeFormsWithDefaults(legacy);
      expect(merged.url).toBe("https://old.example.com");
      expect(merged.wifi.ssid).toBe("OldNet");
      expect(merged.event).toEqual(DEFAULT_FORMS.event);
      expect(merged.location).toEqual(DEFAULT_FORMS.location);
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

    it("should validate Event required title, start/end ordering, and EC capacity", () => {
      const missingTitle = validate("event", {
        ...baseForm,
        event: { ...baseForm.event, title: "   ", start: "2026-07-18T18:00" },
      });
      expect(missingTitle).toContain("Event title is required");

      const badOrder = validate("event", {
        ...baseForm,
        event: {
          ...baseForm.event,
          title: "Workshop",
          start: "2026-07-18T18:00",
          end: "2026-07-18T17:00",
          allDay: false,
        },
      });
      expect(badOrder).toContain("Event end time must be after the start time");

      const validAllDay = validate("event", {
        ...baseForm,
        event: {
          ...baseForm.event,
          title: "Summit",
          start: "2026-07-18",
          end: "2026-07-18",
          allDay: true,
        },
      });
      expect(validAllDay).toEqual([]);

      const tooBig = validate(
        "event",
        {
          ...baseForm,
          event: {
            ...baseForm.event,
            title: "Long Event",
            start: "2026-07-18T18:00",
            description: "x".repeat(1300),
          },
        },
        "H",
      );
      expect(tooBig[0]).toContain("H level's maximum capacity");
    });

    it("should validate Location coordinate bounds and EC capacity", () => {
      expect(
        validate("location", {
          ...baseForm,
          location: { lat: "95", lng: "0", label: "", format: "geo" },
        }),
      ).toEqual(["Latitude must be between -90 and 90"]);

      expect(
        validate("location", {
          ...baseForm,
          location: { lat: "0", lng: "-181", label: "", format: "geo" },
        }),
      ).toEqual(["Longitude must be between -180 and 180"]);

      expect(
        validate("location", {
          ...baseForm,
          location: { lat: "37.7749", lng: "-122.4194", label: "SF", format: "maps" },
        }),
      ).toEqual([]);

      const tooBig = validate(
        "location",
        {
          ...baseForm,
          location: { lat: "37.7749", lng: "-122.4194", label: "a".repeat(1300), format: "geo" },
        },
        "H",
      );
      expect(tooBig[0]).toContain("H level's maximum capacity");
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
      expect(
        summarize("event", { ...baseForm, event: { ...baseForm.event, title: "Launch Party" } }),
      ).toBe("Launch Party");
      expect(
        summarize("location", {
          ...baseForm,
          location: { lat: "37.7749", lng: "-122.4194", label: "Civic Center", format: "geo" },
        }),
      ).toBe("Civic Center (37.7749, -122.4194)");
      expect(
        summarize("location", {
          ...baseForm,
          location: { lat: "37.7749", lng: "-122.4194", label: "", format: "geo" },
        }),
      ).toBe("37.7749, -122.4194");
    });
  });
});
