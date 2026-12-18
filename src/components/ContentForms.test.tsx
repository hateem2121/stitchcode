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

  it("clears only the active tab when clicking Clear form and disables when already empty", () => {
    const customForms: FormState = {
      ...DEFAULT_FORMS,
      url: "https://example.com",
      text: "Keep this text",
    };
    const localPatch = vi.fn();
    render(
      <ToastProvider>
        <ContentForms type="url" setType={setType} forms={customForms} patch={localPatch} />
      </ToastProvider>,
    );

    const clearBtn = screen.getByRole("button", { name: /Clear form/i });
    expect(clearBtn).toBeEnabled();
    fireEvent.click(clearBtn);
    expect(localPatch).toHaveBeenCalledTimes(1);

    const updater = localPatch.mock.calls[0][0] as (f: FormState) => FormState;
    const next = updater(customForms);
    expect(next.url).toBe("");
    expect(next.text).toBe("Keep this text");
    expect(screen.getByText("Form cleared")).toBeInTheDocument();
  });

  it("disables Clear form when the active tab is already empty", () => {
    render(
      <ToastProvider>
        <ContentForms
          type="url"
          setType={setType}
          forms={{ ...DEFAULT_FORMS, url: "" }}
          patch={patch}
        />
      </ToastProvider>,
    );
    expect(screen.getByRole("button", { name: /Clear form/i })).toBeDisabled();
  });

  it("uses plain-language Website label instead of Cool site", () => {
    render(
      <ToastProvider>
        <ContentForms type="url" setType={setType} forms={forms} patch={patch} />
      </ToastProvider>,
    );
    expect(screen.getByRole("button", { name: "Website" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cool site" })).not.toBeInTheDocument();
  });
});
