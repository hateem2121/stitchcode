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
});
