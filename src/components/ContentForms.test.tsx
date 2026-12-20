import { useState } from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ContentForms } from "./ContentForms";
import { DEFAULT_FORMS, validateFields, validateGs1Fields, type FormState } from "../lib/payloads";
import { ToastProvider } from "./ui";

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

  it("supports keyboard navigation (ArrowRight, ArrowLeft, Home, End) and WAI-ARIA tab semantics on QR type tabs", () => {
    function StatefulTabs() {
      const [activeType, setActiveType] = useState<import("../lib/payloads").QRType>("url");
      return (
        <ToastProvider>
          <ContentForms
            type={activeType}
            setType={setActiveType}
            forms={DEFAULT_FORMS}
            patch={vi.fn()}
          />
        </ToastProvider>
      );
    }

    render(<StatefulTabs />);

    const tablist = screen.getByRole("tablist", { name: "QR code type" });
    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(7);

    const urlTab = tabs[0];
    const textTab = tabs[1];
    const phoneTab = tabs[6];

    expect(urlTab).toHaveAttribute("aria-selected", "true");
    expect(urlTab).toHaveAttribute("tabindex", "0");
    expect(textTab).toHaveAttribute("aria-selected", "false");
    expect(textTab).toHaveAttribute("tabindex", "-1");

    const panel = screen.getByRole("tabpanel");
    expect(panel).toHaveAttribute("aria-labelledby", urlTab.id);
    expect(urlTab).toHaveAttribute("aria-controls", panel.id);

    // ArrowRight moves to Text tab
    urlTab.focus();
    fireEvent.keyDown(tablist, { key: "ArrowRight" });
    expect(textTab).toHaveAttribute("aria-selected", "true");
    expect(textTab).toHaveAttribute("tabindex", "0");
    expect(textTab).toHaveFocus();
    expect(screen.getByRole("tabpanel")).toHaveAttribute("aria-labelledby", textTab.id);

    // End jumps to last tab (Phone)
    fireEvent.keyDown(tablist, { key: "End" });
    expect(phoneTab).toHaveAttribute("aria-selected", "true");
    expect(phoneTab).toHaveFocus();

    // ArrowRight wraps around to first tab (URL)
    fireEvent.keyDown(tablist, { key: "ArrowRight" });
    expect(urlTab).toHaveAttribute("aria-selected", "true");
    expect(urlTab).toHaveFocus();

    // ArrowLeft wraps around to last tab (Phone)
    fireEvent.keyDown(tablist, { key: "ArrowLeft" });
    expect(phoneTab).toHaveAttribute("aria-selected", "true");
    expect(phoneTab).toHaveFocus();

    // Home jumps back to first tab (URL)
    fireEvent.keyDown(tablist, { key: "Home" });
    expect(urlTab).toHaveAttribute("aria-selected", "true");
    expect(urlTab).toHaveFocus();
  });
});
