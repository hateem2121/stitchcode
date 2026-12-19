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

  it("does not falsely warn Plain HTTP on bare domains, only explicit http://", () => {
    const { rerender } = render(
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

    rerender(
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

  it("renders GS1 Digital Link tab and live check-digit warning in Print Pro mode", () => {
    render(
      <ToastProvider>
        <ContentForms
          type="gs1"
          setType={setType}
          forms={{
            ...forms,
            gs1: {
              domain: "id.runapparel.com",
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
});
