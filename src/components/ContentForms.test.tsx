import { useState } from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { ContentForms } from "./ContentForms";
import {
  DEFAULT_FORMS,
  validateFields,
  validateGs1Fields,
  type FormState,
  type QRType,
} from "../lib/payloads";
import * as decodeMod from "../lib/decode";
import { ToastProvider } from "./ui";

function StatefulContentForms({
  initialType = "url",
  initialProMode = false,
}: {
  initialType?: QRType;
  initialProMode?: boolean;
} = {}) {
  const [type, setType] = useState<QRType>(initialType);
  const [proMode, setProMode] = useState(initialProMode);
  const [forms, setForms] = useState<FormState>(() => ({
    ...DEFAULT_FORMS,
    wifi: { ...DEFAULT_FORMS.wifi },
    gs1: { ...DEFAULT_FORMS.gs1 },
  }));
  return (
    <ToastProvider>
      <ContentForms
        type={type}
        setType={setType}
        forms={forms}
        patch={setForms}
        proMode={proMode}
        onRequestProMode={() => setProMode(true)}
      />
    </ToastProvider>
  );
}

function StatefulWifiForm() {
  const [forms, setForms] = useState<FormState>(() => ({
    ...DEFAULT_FORMS,
    wifi: { ...DEFAULT_FORMS.wifi },
  }));
  return (
    <ToastProvider>
      <ContentForms type="wifi" setType={vi.fn()} forms={forms} patch={setForms} />
    </ToastProvider>
  );
}

describe("ContentForms component", () => {
  const forms: FormState = { ...DEFAULT_FORMS };
  const setType = vi.fn();
  const patch = vi.fn();

  it("renders URL form and inputs", () => {
    render(
      <ToastProvider>
        <ContentForms type="url" setType={setType} forms={forms} patch={patch} />
      </ToastProvider>,
    );
    expect(screen.getByPlaceholderText("your-site.com")).toBeInTheDocument();
  });

  it("updates URL value on change", () => {
    render(
      <ToastProvider>
        <ContentForms type="url" setType={setType} forms={forms} patch={patch} />
      </ToastProvider>,
    );
    const input = screen.getByPlaceholderText("your-site.com");
    fireEvent.change(input, { target: { value: "RUN-APPAREL.github.io/stitchcode" } });
    expect(patch).toHaveBeenCalled();
  });

  it("renders WiFi form with SSID and password fields", () => {
    render(
      <ToastProvider>
        <ContentForms type="wifi" setType={setType} forms={forms} patch={patch} />
      </ToastProvider>,
    );
    expect(screen.getByPlaceholderText("Studio-Guest")).toBeInTheDocument();
  });

  it("renders WiFi security radiogroup with three radio options and roving tabIndex", () => {
    render(<StatefulWifiForm />);

    const group = screen.getByRole("radiogroup");
    expect(group).toBeInTheDocument();

    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(3);

    const wpa = screen.getByRole("radio", { name: "WPA/WPA2" });
    const wep = screen.getByRole("radio", { name: "WEP" });
    const open = screen.getByRole("radio", { name: "Open" });

    expect(wpa).toHaveAttribute("aria-checked", "true");
    expect(wpa).toHaveAttribute("tabindex", "0");
    expect(wep).toHaveAttribute("aria-checked", "false");
    expect(wep).toHaveAttribute("tabindex", "-1");
    expect(open).toHaveAttribute("aria-checked", "false");
    expect(open).toHaveAttribute("tabindex", "-1");
  });

  it("updates WiFi encryption on click and disables password when Open is active", () => {
    render(<StatefulWifiForm />);

    const passwordInput = screen.getByLabelText("Password");
    expect(passwordInput).toBeEnabled();

    const wep = screen.getByRole("radio", { name: "WEP" });
    fireEvent.click(wep);
    expect(wep).toHaveAttribute("aria-checked", "true");
    expect(passwordInput).toBeEnabled();

    const open = screen.getByRole("radio", { name: "Open" });
    fireEvent.click(open);
    expect(open).toHaveAttribute("aria-checked", "true");
    expect(passwordInput).toBeDisabled();

    const wpa = screen.getByRole("radio", { name: "WPA/WPA2" });
    fireEvent.click(wpa);
    expect(wpa).toHaveAttribute("aria-checked", "true");
    expect(passwordInput).toBeEnabled();
  });

  it("supports arrow-key navigation on WiFi security radiogroup", () => {
    render(<StatefulWifiForm />);

    const group = screen.getByRole("radiogroup");
    const wpa = screen.getByRole("radio", { name: "WPA/WPA2" });
    const wep = screen.getByRole("radio", { name: "WEP" });
    const open = screen.getByRole("radio", { name: "Open" });
    const passwordInput = screen.getByLabelText("Password");

    wpa.focus();
    fireEvent.keyDown(group, { key: "ArrowRight" });
    expect(wep).toHaveAttribute("aria-checked", "true");
    expect(wep).toHaveFocus();
    expect(passwordInput).toBeEnabled();

    fireEvent.keyDown(group, { key: "ArrowRight" });
    expect(open).toHaveAttribute("aria-checked", "true");
    expect(open).toHaveFocus();
    expect(passwordInput).toBeDisabled();

    fireEvent.keyDown(group, { key: "ArrowLeft" });
    expect(wep).toHaveAttribute("aria-checked", "true");
    expect(wep).toHaveFocus();
    expect(passwordInput).toBeEnabled();
  });

  it("renders Email form with recipient field", () => {
    render(
      <ToastProvider>
        <ContentForms type="email" setType={setType} forms={forms} patch={patch} />
      </ToastProvider>,
    );
    expect(screen.getByPlaceholderText("hello@studio.co")).toBeInTheDocument();
  });

  it("keeps pristine invalid fields calm until blur, then shows inline errors with ARIA bindings", () => {
    const wifiValidation = validateFields("wifi", DEFAULT_FORMS, "M");
    render(
      <ToastProvider>
        <ContentForms
          type="wifi"
          setType={setType}
          forms={DEFAULT_FORMS}
          patch={patch}
          validation={wifiValidation}
        />
      </ToastProvider>,
    );

    const ssidInput = screen.getByLabelText("Network name (SSID)");
    const passInput = screen.getByLabelText("Password");

    // Pristine fields should not show inline errors or aria-invalid
    expect(ssidInput).not.toHaveAttribute("aria-invalid");
    expect(passInput).not.toHaveAttribute("aria-invalid");
    expect(screen.queryByText("Network name (SSID) is required")).not.toBeInTheDocument();

    // Blur SSID and Password -> inline errors appear with aria-invalid + aria-describedby
    fireEvent.blur(ssidInput);
    fireEvent.blur(passInput);

    const ssidError = screen.getByText("Network name (SSID) is required");
    const passError = screen.getByText("Password required for WPA / WEP");
    expect(ssidInput).toHaveAttribute("aria-invalid", "true");
    expect(ssidInput).toHaveAttribute("aria-describedby", ssidError.id);
    expect(passInput).toHaveAttribute("aria-invalid", "true");
    expect(passInput).toHaveAttribute("aria-describedby", passError.id);
    expect(screen.getByText("2 fields need fixing")).toBeInTheDocument();
  });

  it("shows inline error with ARIA bindings on TextArea after blur", () => {
    const textValidation = validateFields("text", { ...DEFAULT_FORMS, text: "" }, "M");
    render(
      <ToastProvider>
        <ContentForms
          type="text"
          setType={setType}
          forms={{ ...DEFAULT_FORMS, text: "" }}
          patch={patch}
          validation={textValidation}
        />
      </ToastProvider>,
    );

    const textarea = screen.getByLabelText("Your message");
    expect(textarea).not.toHaveAttribute("aria-invalid");

    fireEvent.blur(textarea);
    const err = screen.getByText("Type something to encode");
    expect(textarea).toHaveAttribute("aria-invalid", "true");
    expect(textarea).toHaveAttribute("aria-describedby", err.id);
  });

  it("hides Plain HTTP warning for bare domains and https://, shows only for explicit http://", () => {
    const { rerender } = render(
      <ToastProvider>
        <ContentForms
          type="url"
          setType={setType}
          forms={{ ...DEFAULT_FORMS, url: "wikipedia.org/wiki/QR_code" }}
          patch={patch}
        />
      </ToastProvider>,
    );
    expect(screen.queryByText(/Plain HTTP/i)).not.toBeInTheDocument();

    rerender(
      <ToastProvider>
        <ContentForms
          type="url"
          setType={setType}
          forms={{ ...DEFAULT_FORMS, url: "https://example.com" }}
          patch={patch}
        />
      </ToastProvider>,
    );
    expect(screen.queryByText(/Plain HTTP/i)).not.toBeInTheDocument();

    rerender(
      <ToastProvider>
        <ContentForms
          type="url"
          setType={setType}
          forms={{ ...DEFAULT_FORMS, url: "http://example.com" }}
          patch={patch}
        />
      </ToastProvider>,
    );
    expect(screen.getByText(/Plain HTTP/i)).toBeInTheDocument();
  });

  it("renders GS1 Digital Link tab and live check-digit warning in Print Pro mode", () => {
    render(
      <ToastProvider>
        <ContentForms
          type="gs1"
          setType={setType}
          forms={{
            ...forms,
            gs1: {
              domain: "id.example.com",
              gtin: "9506000134359",
              cpv: "",
              lot: "",
              serial: "",
              expiry: "",
            },
          }}
          patch={patch}
          proMode
        />
      </ToastProvider>,
    );
    expect(screen.getByRole("tab", { name: /GS1/i })).toBeInTheDocument();
    expect(screen.getByText(/Garment hangtag/i)).toBeInTheDocument();
    expect(screen.getByText(/should be 2/i)).toBeInTheDocument();
  });

  it("shows plain-language GS1 labels, required cues, inline calendar error, and copyable wrapping URI preview", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    const validForms: FormState = {
      ...DEFAULT_FORMS,
      gs1: {
        domain: "id.runapparel.com",
        gtin: "9506000134352",
        cpv: "AW26",
        lot: "LOT42",
        serial: "SN0001",
        expiry: "2028-02-29",
      },
    };
    const { rerender } = render(
      <ToastProvider>
        <ContentForms
          type="gs1"
          setType={setType}
          forms={validForms}
          patch={patch}
          proMode
          validation={validateFields("gs1", validForms, "M")}
        />
      </ToastProvider>,
    );

    expect(
      screen.getByText(/Create a retail product link that works with both store scanners and smartphone cameras/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /Brand website domain/i })).toHaveAttribute("aria-required", "true");
    expect(screen.getByRole("textbox", { name: /Product barcode number \(GTIN\)/i })).toHaveAttribute(
      "aria-required",
      "true",
    );
    expect(screen.getByRole("textbox", { name: /Batch or lot number/i })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /Serial number/i })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /Product variant/i })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /Expiry date \(optional\)/i })).toBeInTheDocument();
    expect(screen.queryByText(/AI 10|AI 17|AI 21|AI 22|Mod-10|Sunrise 2027/i)).not.toBeInTheDocument();

    const expectedUri =
      "https://id.runapparel.com/01/09506000134352/22/AW26/10/LOT42/21/SN0001?17=280229";
    const previewCode = screen.getByText(expectedUri);
    expect(previewCode.className).toContain("break-all");
    expect(previewCode.className).not.toContain("truncate");

    const copyBtn = screen.getByRole("button", { name: /Copy link/i });
    fireEvent.click(copyBtn);
    expect(writeText).toHaveBeenCalledWith(expectedUri);
    expect(await screen.findByRole("button", { name: /Copied/i })).toBeInTheDocument();

    // Entering an impossible date shows an inline error and hides the copyable URI preview
    const invalidForms: FormState = {
      ...validForms,
      gs1: { ...validForms.gs1, expiry: "2027-02-30" },
    };
    rerender(
      <ToastProvider>
        <ContentForms
          type="gs1"
          setType={setType}
          forms={invalidForms}
          patch={patch}
          proMode
          validation={validateFields("gs1", invalidForms, "M")}
        />
      </ToastProvider>,
    );

    const expiryInput = screen.getByRole("textbox", { name: /Expiry date \(optional\)/i });
    fireEvent.blur(expiryInput);
    expect(expiryInput).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText(/valid calendar date/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Copy link/i })).not.toBeInTheDocument();
  });

  it("shows GS1 domain validation errors with ARIA bindings and one-click cleanup for query strings, fragments, and dotless hosts", () => {
    function StatefulGs1Form() {
      const [state, setState] = useState<FormState>(() => ({
        ...DEFAULT_FORMS,
        gs1: {
          domain: "id.example.com",
          gtin: "9506000134352",
          cpv: "",
          lot: "LOT42",
          serial: "",
          expiry: "",
        },
      }));
      return (
        <ToastProvider>
          <ContentForms
            type="gs1"
            setType={vi.fn()}
            forms={state}
            patch={setState}
            proMode
            validation={validateFields("gs1", state, "M")}
          />
        </ToastProvider>
      );
    }

    render(<StatefulGs1Form />);
    const domainInput = screen.getByRole("textbox", { name: /Brand website domain/i });

    // Query string: inline alert, aria-invalid, aria-describedby, blocked preview, one-click cleanup
    fireEvent.change(domainInput, { target: { value: "id.example.com/foo?bar=1" } });
    const queryAlert = screen.getByRole("alert");
    expect(queryAlert).toHaveTextContent("Remove the query string (?bar=1) from your brand domain.");
    expect(domainInput).toHaveAttribute("aria-invalid", "true");
    expect(domainInput).toHaveAttribute("aria-describedby", queryAlert.id);
    expect(screen.queryByRole("button", { name: /Copy link/i })).not.toBeInTheDocument();

    const cleanQueryBtn = screen.getByRole("button", { name: "Use id.example.com/foo" });
    fireEvent.click(cleanQueryBtn);
    expect(domainInput).toHaveValue("id.example.com/foo");
    expect(domainInput).not.toHaveAttribute("aria-invalid");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(
      screen.getByText("https://id.example.com/foo/01/09506000134352/10/LOT42"),
    ).toBeInTheDocument();

    // Fragment: fragment-specific alert and one-click cleanup
    fireEvent.change(domainInput, { target: { value: "id.example.com#frag" } });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Remove the hash fragment (#frag) from your brand domain.",
    );
    expect(screen.queryByRole("button", { name: /Copy link/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Use id.example.com" }));
    expect(domainInput).toHaveValue("id.example.com");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    // Dotless host: dotless-host error with NO cleanup button and blocked preview
    fireEvent.change(domainInput, { target: { value: "notadomain" } });
    expect(screen.getByRole("alert")).toHaveTextContent(/full domain name with a dot/i);
    expect(domainInput).toHaveAttribute("aria-invalid", "true");
    expect(screen.queryByRole("button", { name: /^Use /i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Copy link/i })).not.toBeInTheDocument();
  });

  it("matches validateGs1Fields for live GTIN banner without validation prop and hides preview on any GS1 field error", () => {
    const badGtinGs1 = {
      domain: "id.example.com",
      gtin: "9506000134359",
      cpv: "",
      lot: "",
      serial: "",
      expiry: "",
    };
    const { rerender } = render(
      <ToastProvider>
        <ContentForms
          type="gs1"
          setType={setType}
          forms={{ ...DEFAULT_FORMS, gs1: badGtinGs1 }}
          patch={patch}
          proMode
        />
      </ToastProvider>,
    );

    const expectedGtinError = validateGs1Fields(badGtinGs1)["gs1.gtin"]!;
    expect(screen.getByText(expectedGtinError)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Copy link/i })).not.toBeInTheDocument();

    // Blank GTIN keeps the live banner hidden while still gating the URI preview
    rerender(
      <ToastProvider>
        <ContentForms
          type="gs1"
          setType={setType}
          forms={{ ...DEFAULT_FORMS, gs1: { ...badGtinGs1, gtin: "   " } }}
          patch={patch}
          proMode
        />
      </ToastProvider>,
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Copy link/i })).not.toBeInTheDocument();

    // Over-length lot hides the URI preview even when GTIN and domain are valid
    rerender(
      <ToastProvider>
        <ContentForms
          type="gs1"
          setType={setType}
          forms={{
            ...DEFAULT_FORMS,
            gs1: {
              domain: "id.example.com",
              gtin: "9506000134352",
              cpv: "",
              lot: "L".repeat(21),
              serial: "",
              expiry: "",
            },
          }}
          patch={patch}
          proMode
        />
      </ToastProvider>,
    );
    expect(screen.queryByRole("button", { name: /Copy link/i })).not.toBeInTheDocument();
  });

  it("renders semantic url, email, and tel input types across forms", () => {
    const { rerender } = render(
      <ToastProvider>
        <ContentForms type="url" setType={setType} forms={forms} patch={patch} />
      </ToastProvider>,
    );
    expect(screen.getByPlaceholderText("your-site.com")).toHaveAttribute("type", "url");

    rerender(
      <ToastProvider>
        <ContentForms type="email" setType={setType} forms={forms} patch={patch} />
      </ToastProvider>,
    );
    expect(screen.getByPlaceholderText("hello@studio.co")).toHaveAttribute("type", "email");

    rerender(
      <ToastProvider>
        <ContentForms type="phone" setType={setType} forms={forms} patch={patch} />
      </ToastProvider>,
    );
    expect(screen.getByPlaceholderText("+44 7700 900123")).toHaveAttribute("type", "tel");

    rerender(
      <ToastProvider>
        <ContentForms type="sms" setType={setType} forms={forms} patch={patch} />
      </ToastProvider>,
    );
    expect(screen.getByPlaceholderText("+44 7700 900123")).toHaveAttribute("type", "tel");

    rerender(
      <ToastProvider>
        <ContentForms type="vcard" setType={setType} forms={forms} patch={patch} />
      </ToastProvider>,
    );
    expect(screen.getByPlaceholderText("+44 20 7946 0000")).toHaveAttribute("type", "tel");
    expect(screen.getByPlaceholderText("ada@engines.co")).toHaveAttribute("type", "email");
    expect(screen.getByPlaceholderText("https://engines.co")).toHaveAttribute("type", "url");
  });

  it("does not suppress focus-visible outlines on TextInput or TextArea", () => {
    const { rerender } = render(
      <ToastProvider>
        <ContentForms type="url" setType={setType} forms={forms} patch={patch} />
      </ToastProvider>,
    );
    const input = screen.getByPlaceholderText("your-site.com");
    expect(input.className).not.toContain("outline-none");

    rerender(
      <ToastProvider>
        <ContentForms type="text" setType={setType} forms={forms} patch={patch} />
      </ToastProvider>,
    );
    const textarea = screen.getByPlaceholderText("Type anything you want people to read when they scan…");
    expect(textarea.className).not.toContain("outline-none");
  });

  describe("inline QR image import", () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("imports a Wi-Fi QR image via Import QR file picker, shows confirmation strip with raw toggle, and supports Undo", async () => {
      const wifiRaw = "WIFI:T:WPA;S:Studio-Guest-5G;P:printpress2026;;";
      vi.spyOn(decodeMod, "decodeQRFromImage").mockResolvedValue(wifiRaw);

      render(<StatefulContentForms initialType="url" />);

      const urlInput = screen.getByPlaceholderText("your-site.com");
      fireEvent.change(urlInput, { target: { value: "https://original.example" } });

      const fileInput = screen.getByLabelText("Import QR code image") as HTMLInputElement;
      const file = new File(["png-bytes"], "legacy-wifi-qr.png", { type: "image/png" });
      fireEvent.change(fileInput, { target: { files: [file] } });

      await waitFor(() => {
        expect(screen.getByLabelText("Network name (SSID)")).toHaveValue("Studio-Guest-5G");
      });
      expect(screen.getByLabelText("Password")).toHaveValue("printpress2026");
      const notice = screen.getByLabelText("Imported QR code notice");
      expect(within(notice).getByText(/legacy-wifi-qr\.png/)).toBeInTheDocument();
      expect(within(notice).getByText(/Detected Wi-Fi network/)).toBeInTheDocument();

      // Toggle View raw
      const rawBtn = within(notice).getByRole("button", { name: "View raw" });
      fireEvent.click(rawBtn);
      expect(within(notice).getByText(wifiRaw)).toBeInTheDocument();
      expect(within(notice).getByRole("button", { name: "Hide raw" })).toBeInTheDocument();

      // Undo restores previous type and URL value
      fireEvent.click(within(notice).getByRole("button", { name: "Undo" }));
      await waitFor(() => {
        expect(screen.getByPlaceholderText("your-site.com")).toHaveValue("https://original.example");
      });
      expect(screen.queryByLabelText("Imported QR code notice")).not.toBeInTheDocument();
    });

    it("supports drag-and-drop onto the 01 · What it says card and dismissible confirmation strip", async () => {
      vi.spyOn(decodeMod, "decodeQRFromImage").mockResolvedValue("https://restyled.example/docs");

      render(<StatefulContentForms initialType="text" />);
      const heading = screen.getByText("01 · What it says");
      const cardZone = heading.closest("div[class*='relative']")!;

      fireEvent.dragEnter(cardZone, { dataTransfer: { files: [] } });
      expect(screen.getByText("Drop QR image to decode offline")).toBeInTheDocument();

      const file = new File(["svg-bytes"], "badge.svg", { type: "image/svg+xml" });
      fireEvent.drop(cardZone, { dataTransfer: { files: [file] } });

      await waitFor(() => {
        expect(screen.getByPlaceholderText("your-site.com")).toHaveValue("https://restyled.example/docs");
      });
      const notice = screen.getByLabelText("Imported QR code notice");
      expect(within(notice).getByText(/badge\.svg/)).toBeInTheDocument();

      fireEvent.click(within(notice).getByRole("button", { name: "Dismiss import notice" }));
      expect(screen.queryByLabelText("Imported QR code notice")).not.toBeInTheDocument();
    });

    it("decodes pasted clipboard images outside inputs and ignores paste inside text inputs", async () => {
      const decodeSpy = vi
        .spyOn(decodeMod, "decodeQRFromImage")
        .mockResolvedValue("tel:+447700900123");

      render(<StatefulContentForms initialType="url" />);

      const urlInput = screen.getByPlaceholderText("your-site.com");
      urlInput.focus();
      const pastedFile = new File(["png"], "clip.png", { type: "image/png" });
      const pasteInsideEvent = new Event("paste", { bubbles: true, cancelable: true });
      Object.defineProperty(pasteInsideEvent, "clipboardData", {
        value: {
          items: [{ kind: "file", type: "image/png", getAsFile: () => pastedFile }],
        },
      });
      urlInput.dispatchEvent(pasteInsideEvent);
      expect(decodeSpy).not.toHaveBeenCalled();

      // Blur input and paste on window
      urlInput.blur();
      const pasteGlobalEvent = new Event("paste", { bubbles: true, cancelable: true });
      Object.defineProperty(pasteGlobalEvent, "clipboardData", {
        value: {
          items: [{ kind: "file", type: "image/png", getAsFile: () => pastedFile }],
        },
      });
      window.dispatchEvent(pasteGlobalEvent);

      await waitFor(() => {
        expect(screen.getByLabelText("Phone number")).toHaveValue("+447700900123");
      });
      expect(decodeSpy).toHaveBeenCalledTimes(1);
    });

    it("auto-switches to Print Pro when importing a GS1 Digital Link in Studio mode", async () => {
      vi.spyOn(decodeMod, "decodeQRFromImage").mockResolvedValue(
        "https://id.example.com/01/09506000134352/22/AW26/10/LOT42/21/SN0001?17=271231",
      );

      render(<StatefulContentForms initialType="url" initialProMode={false} />);
      expect(screen.queryByRole("tab", { name: /GS1/i })).not.toBeInTheDocument();

      const fileInput = screen.getByLabelText("Import QR code image") as HTMLInputElement;
      const file = new File(["png"], "hangtag.png", { type: "image/png" });
      fireEvent.change(fileInput, { target: { files: [file] } });

      await waitFor(() => {
        expect(screen.getByRole("tab", { name: /GS1/i })).toBeInTheDocument();
      });
      expect(screen.getByRole("textbox", { name: /Brand website domain/i })).toHaveValue("id.example.com");
      expect(screen.getByRole("textbox", { name: /Product barcode number \(GTIN\)/i })).toHaveValue(
        "09506000134352",
      );
      expect(screen.getByRole("textbox", { name: /Batch or lot number/i })).toHaveValue("LOT42");
      expect(screen.getByRole("textbox", { name: /Serial number/i })).toHaveValue("SN0001");
      expect(screen.getByRole("textbox", { name: /Product variant/i })).toHaveValue("AW26");
      expect(screen.getByRole("textbox", { name: /Expiry date \(optional\)/i })).toHaveValue("271231");
      expect(screen.getByText(/switched to Print Pro/i)).toBeInTheDocument();
    });

    it("preserves existing form state and shows an actionable error toast on unreadable images", async () => {
      vi.spyOn(decodeMod, "decodeQRFromImage").mockResolvedValue(null);

      render(<StatefulContentForms initialType="url" />);
      const urlInput = screen.getByPlaceholderText("your-site.com");
      fireEvent.change(urlInput, { target: { value: "https://keep-me.example" } });

      const fileInput = screen.getByLabelText("Import QR code image") as HTMLInputElement;
      const file = new File(["blurry"], "blurry-logo.png", { type: "image/png" });
      fireEvent.change(fileInput, { target: { files: [file] } });

      await waitFor(() => {
        expect(screen.getByText(/No readable QR code found/i)).toBeInTheDocument();
      });
      expect(screen.getByPlaceholderText("your-site.com")).toHaveValue("https://keep-me.example");
    });
  });
});
