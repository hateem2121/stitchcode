import { useState } from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ContentForms } from "./ContentForms";
import { DEFAULT_FORMS, type FormState, type QRType } from "../lib/payloads";
import { ToastProvider } from "./ui";

function StatefulContentForms({
  initialType = "url",
  initialForms = DEFAULT_FORMS,
}: {
  initialType?: QRType;
  initialForms?: FormState;
}) {
  const [type, setType] = useState<QRType>(initialType);
  const [forms, setForms] = useState<FormState>(initialForms);
  return (
    <ToastProvider>
      <ContentForms type={type} setType={setType} forms={forms} patch={setForms} />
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

  it("shows Undo toast on Surprise me! and restores previous type and forms", async () => {
    render(
      <StatefulContentForms
        initialType="url"
        initialForms={{ ...DEFAULT_FORMS, url: "https://my-custom-site.example" }}
      />,
    );

    expect(screen.getByDisplayValue("https://my-custom-site.example")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Surprise me!/i }));
    // Switched to text tab with a surprise message
    expect(screen.queryByDisplayValue("https://my-custom-site.example")).not.toBeInTheDocument();
    const undoBtn = screen.getByRole("button", { name: "Undo" });
    expect(undoBtn).toBeInTheDocument();

    fireEvent.click(undoBtn);
    expect(screen.getByDisplayValue("https://my-custom-site.example")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
    });
  });

  it("shows Undo toast on quick-idea chip and restores previous type and forms", () => {
    render(
      <StatefulContentForms
        initialType="url"
        initialForms={{ ...DEFAULT_FORMS, url: "https://before-idea.example" }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Home Wi-Fi/i }));
    expect(screen.getByDisplayValue("Home-Sweet-Home")).toBeInTheDocument();

    const undoBtn = screen.getByRole("button", { name: "Undo" });
    fireEvent.click(undoBtn);

    expect(screen.getByDisplayValue("https://before-idea.example")).toBeInTheDocument();
    expect(screen.queryByDisplayValue("Home-Sweet-Home")).not.toBeInTheDocument();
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
