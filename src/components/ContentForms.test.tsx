import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ContentForms } from "./ContentForms";
import { DEFAULT_FORMS, validateFields, type FormState } from "../lib/payloads";
import { ToastProvider } from "./ui";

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
          forms={{ ...DEFAULT_FORMS, url: "https://stitchcode.run" }}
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
});
