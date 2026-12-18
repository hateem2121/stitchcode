import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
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

  it("keeps a polite ARIA status container mounted for the plain HTTP warning without nested live regions", () => {
    const httpsForms: FormState = { ...DEFAULT_FORMS, url: "https://example.com" };
    const { rerender } = render(
      <ToastProvider>
        <ContentForms type="url" setType={setType} forms={httpsForms} patch={patch} />
      </ToastProvider>,
    );

    const tabpanel = screen.getByRole("tabpanel");
    const statusRegion = within(tabpanel).getByRole("status");
    expect(statusRegion).toHaveAttribute("aria-live", "polite");
    expect(statusRegion).toHaveAttribute("aria-atomic", "true");
    expect(statusRegion).toBeEmptyDOMElement();

    const httpForms: FormState = { ...DEFAULT_FORMS, url: "http://example.com" };
    rerender(
      <ToastProvider>
        <ContentForms type="url" setType={setType} forms={httpForms} patch={patch} />
      </ToastProvider>,
    );

    const warningText = screen.getByText("Plain HTTP — most phones will flag this as insecure.");
    expect(statusRegion).toContainElement(warningText);
    expect(warningText).not.toHaveAttribute("role");
    expect(warningText).not.toHaveAttribute("aria-live");

    rerender(
      <ToastProvider>
        <ContentForms type="url" setType={setType} forms={httpsForms} patch={patch} />
      </ToastProvider>,
    );

    expect(within(tabpanel).getByRole("status")).toBe(statusRegion);
    expect(statusRegion).toBeEmptyDOMElement();
  });
});
