import { useState } from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ContentForms } from "./ContentForms";
import { DEFAULT_FORMS, validateFields, type FormState } from "../lib/payloads";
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

function StatefulVCardForm({ initial }: { initial?: Partial<FormState["vcard"]> } = {}) {
  const [forms, setForms] = useState<FormState>(() => ({
    ...DEFAULT_FORMS,
    vcard: { ...DEFAULT_FORMS.vcard, ...initial },
  }));
  return (
    <ToastProvider>
      <ContentForms type="vcard" setType={vi.fn()} forms={forms} patch={setForms} />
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

  it("renders vCard optional work phone, address, and note fields inside a collapsible disclosure", () => {
    render(<StatefulVCardForm />);

    const toggle = screen.getByRole("button", {
      name: /More details \(work phone, address, note\)/i,
    });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle.className).not.toContain("outline-none");
    expect(screen.queryByLabelText("Work phone")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Street address")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Note")).not.toBeInTheDocument();
    expect(screen.queryByText(/filled/i)).not.toBeInTheDocument();

    // Expand disclosure
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const panelId = toggle.getAttribute("aria-controls");
    expect(panelId).toBeTruthy();
    expect(document.getElementById(panelId!)).not.toBeNull();

    const workPhone = screen.getByLabelText("Work phone");
    expect(workPhone).toHaveAttribute("type", "tel");
    expect(screen.getByLabelText("Street address")).toBeInTheDocument();
    expect(screen.getByLabelText("City")).toBeInTheDocument();
    expect(screen.getByLabelText("State / Region")).toBeInTheDocument();
    expect(screen.getByLabelText("Postal code")).toBeInTheDocument();
    expect(screen.getByLabelText("Country")).toBeInTheDocument();
    expect(screen.getByLabelText("Note")).toBeInTheDocument();
    expect(screen.getByText(/makes the QR code denser/i)).toBeInTheDocument();

    // Fill three optional fields and collapse — count badge should persist
    fireEvent.change(workPhone, { target: { value: "+44 20 7946 0199" } });
    fireEvent.change(screen.getByLabelText("City"), { target: { value: "London" } });
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Keynote speaker" } });
    expect(screen.getByText("3 filled")).toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByLabelText("Work phone")).not.toBeInTheDocument();
    expect(screen.getByText("3 filled")).toBeInTheDocument();
  });

  it("shows the filled count badge on collapsed vCard details when pre-populated", () => {
    render(
      <StatefulVCardForm
        initial={{
          workPhone: "+44 20 7946 0199",
          street: "10 St James's Square",
          city: "   ",
        }}
      />,
    );
    expect(screen.getByText("2 filled")).toBeInTheDocument();
  });
});
