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

  it("renders all 9 content tabs including Event and Location", () => {
    render(
      <ToastProvider>
        <ContentForms type="url" setType={setType} forms={forms} patch={patch} />
      </ToastProvider>,
    );
    expect(screen.getAllByRole("tab")).toHaveLength(9);
    expect(screen.getByRole("tab", { name: "Event" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Location" })).toBeInTheDocument();
  });

  it("renders Event form fields and toggles all-day mode", () => {
    const localPatch = vi.fn();
    render(
      <ToastProvider>
        <ContentForms type="event" setType={setType} forms={forms} patch={localPatch} />
      </ToastProvider>,
    );
    expect(screen.getByPlaceholderText("Summer Design Meetup")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Maker Hall, 123 Main St")).toBeInTheDocument();

    const checkbox = screen.getByRole("checkbox", { name: /All-day event/i });
    fireEvent.click(checkbox);
    expect(localPatch).toHaveBeenCalled();
    const updater = localPatch.mock.calls[0][0] as (f: FormState) => FormState;
    const next = updater({
      ...forms,
      event: { ...forms.event, start: "2026-07-18T18:00", end: "2026-07-18T21:00", allDay: false },
    });
    expect(next.event.allDay).toBe(true);
    expect(next.event.start).toBe("2026-07-18");
    expect(next.event.end).toBe("2026-07-18");
  });

  it("renders Location form, switches format, and extracts coordinates offline", () => {
    const localPatch = vi.fn();
    render(
      <ToastProvider>
        <ContentForms type="location" setType={setType} forms={forms} patch={localPatch} />
      </ToastProvider>,
    );

    const pasteInput = screen.getByLabelText("Paste coordinates or map link");
    fireEvent.change(pasteInput, {
      target: { value: "https://maps.google.com/?q=37.7749,-122.4194" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Extract/i }));

    expect(localPatch).toHaveBeenCalled();
    const extractUpdater = localPatch.mock.calls[0][0] as (f: FormState) => FormState;
    const extracted = extractUpdater(forms);
    expect(extracted.location.lat).toBe("37.7749");
    expect(extracted.location.lng).toBe("-122.4194");

    fireEvent.click(screen.getByRole("radio", { name: "HTTPS Map URL" }));
    const fmtUpdater = localPatch.mock.calls[1][0] as (f: FormState) => FormState;
    expect(fmtUpdater(forms).location.format).toBe("maps");
  });

  it("loads Event and Location quick ideas", () => {
    const localSetType = vi.fn();
    const localPatch = vi.fn();
    render(
      <ToastProvider>
        <ContentForms type="url" setType={localSetType} forms={forms} patch={localPatch} />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Launch party" }));
    expect(localSetType).toHaveBeenCalledWith("event");

    fireEvent.click(screen.getByRole("button", { name: "Venue pin" }));
    expect(localSetType).toHaveBeenCalledWith("location");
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
