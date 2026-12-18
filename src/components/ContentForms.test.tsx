import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ContentForms } from "./ContentForms";
import { DEFAULT_FORMS, type FormState } from "../lib/payloads";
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

    const pasteInput = screen.getByLabelText(/Paste coordinates or map link/i);
    fireEvent.change(pasteInput, {
      target: { value: "https://maps.google.com/?q=37.7749,-122.4194" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Extract/i }));

    expect(localPatch).toHaveBeenCalled();
    const extractUpdater = localPatch.mock.calls[0][0] as (f: FormState) => FormState;
    const extracted = extractUpdater(forms);
    expect(extracted.location.lat).toBe("37.7749");
    expect(extracted.location.lng).toBe("-122.4194");

    fireEvent.click(screen.getByRole("button", { name: "HTTPS Map URL" }));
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
});
