import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ContentForms } from "./ContentForms";
import { DEFAULT_FORMS, type FormState } from "../lib/payloads";
import { Seg, ToastProvider } from "./ui";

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

  it("renders WiFi security using shared Seg with radiogroup semantics and text-bg active class", () => {
    const localPatch = vi.fn();
    render(
      <ToastProvider>
        <ContentForms type="wifi" setType={setType} forms={forms} patch={localPatch} />
      </ToastProvider>,
    );

    const group = screen.getByRole("radiogroup", { name: "Security" });
    expect(group).toBeInTheDocument();

    const wpa = screen.getByRole("radio", { name: "WPA/WPA2" });
    const wep = screen.getByRole("radio", { name: "WEP" });
    const open = screen.getByRole("radio", { name: "Open" });

    expect(wpa).toHaveAttribute("aria-checked", "true");
    expect(wpa.className).toContain("text-bg");
    expect(wpa.className).not.toContain("text-accent-ink");
    expect(wep).toHaveAttribute("aria-checked", "false");
    expect(open).toHaveAttribute("aria-checked", "false");

    fireEvent.keyDown(group, { key: "ArrowRight" });
    expect(localPatch).toHaveBeenCalledTimes(1);
    const updated = localPatch.mock.calls[0][0](forms);
    expect(updated.wifi.encryption).toBe("WEP");
  });

  it("renders Seg active option with text-bg foreground token", () => {
    const onChange = vi.fn();
    render(
      <Seg
        aria-label="Dot shape"
        value="square"
        onChange={onChange}
        options={[
          { value: "square", label: "Square" },
          { value: "rounded", label: "Rounded" },
        ]}
      />,
    );

    const active = screen.getByRole("radio", { name: "Square" });
    const inactive = screen.getByRole("radio", { name: "Rounded" });
    expect(active).toHaveAttribute("aria-checked", "true");
    expect(active.className).toContain("text-bg");
    expect(active.className).not.toContain("text-accent-ink");
    expect(inactive.className).toContain("text-ink-dim");
  });

  it("renders Email form with recipient field", () => {
    render(
      <ToastProvider>
        <ContentForms type="email" setType={setType} forms={forms} patch={patch} />
      </ToastProvider>,
    );
    expect(screen.getByPlaceholderText("hello@studio.co")).toBeInTheDocument();
  });
});
