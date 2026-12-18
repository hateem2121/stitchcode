import { useState } from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ContentForms } from "./ContentForms";
import { DEFAULT_FORMS, type FormState } from "../lib/payloads";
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

  it("does not show Plain HTTP warning for bare domains auto-upgraded to HTTPS", () => {
    render(
      <ToastProvider>
        <ContentForms
          type="url"
          setType={setType}
          forms={{ ...forms, url: "wikipedia.org/wiki/QR_code" }}
          patch={patch}
        />
      </ToastProvider>,
    );
    expect(screen.queryByText(/Plain HTTP/i)).not.toBeInTheDocument();
  });

  it("shows Plain HTTP warning only for explicit http:// URLs", () => {
    render(
      <ToastProvider>
        <ContentForms
          type="url"
          setType={setType}
          forms={{ ...forms, url: "http://example.com" }}
          patch={patch}
        />
      </ToastProvider>,
    );
    expect(screen.getByText(/Plain HTTP/i)).toBeInTheDocument();
  });

  it("shows inline error for unsupported URL scheme without Plain HTTP warning", () => {
    render(
      <ToastProvider>
        <ContentForms
          type="url"
          setType={setType}
          forms={{ ...forms, url: "ftp://example.com" }}
          patch={patch}
        />
      </ToastProvider>,
    );
    expect(screen.getByText("URLs start with http:// or https://")).toBeInTheDocument();
    expect(screen.queryByText(/Plain HTTP/i)).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText("your-site.com")).toHaveAttribute("aria-invalid", "true");
  });

  it("shows inline field errors and amber count badge for empty Wi-Fi form", () => {
    render(
      <ToastProvider>
        <ContentForms type="wifi" setType={setType} forms={forms} patch={patch} />
      </ToastProvider>,
    );
    expect(screen.getByText("2 fields needed")).toBeInTheDocument();
    expect(screen.getByText("Network name (SSID) is required")).toBeInTheDocument();
    expect(screen.getByText("Password required for WPA / WEP")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Studio-Guest")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByPlaceholderText("Enter Wi-Fi password")).toHaveAttribute("aria-invalid", "true");
  });

  it("shows inline required errors for empty vCard, email, sms, phone, and text tabs", () => {
    const cases: Array<{ type: "vcard" | "email" | "sms" | "phone" | "text"; expected: string }> = [
      { type: "vcard", expected: "Add at least a first or last name" },
      { type: "email", expected: "Recipient address is required" },
      { type: "sms", expected: "Enter a valid phone number" },
      { type: "phone", expected: "Enter a valid phone number" },
      { type: "text", expected: "Type something to encode" },
    ];
    for (const c of cases) {
      const { unmount } = render(
        <ToastProvider>
          <ContentForms type={c.type} setType={setType} forms={forms} patch={patch} />
        </ToastProvider>,
      );
      expect(screen.getByText(c.expected)).toBeInTheDocument();
      unmount();
    }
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
});
