import { useState } from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { MotionGlobalConfig } from "motion/react";
import { ContentForms } from "./ContentForms";
import { DEFAULT_FORMS, type FormState, type QRType } from "../lib/payloads";
import { ToastProvider } from "./ui";

function StatefulContentForms({
  initialType = "url",
  initialForms = DEFAULT_FORMS,
  onUndoPreset,
}: {
  initialType?: QRType;
  initialForms?: FormState;
  onUndoPreset?: (prevType: QRType, prevForms: FormState) => void;
}) {
  const [type, setType] = useState<QRType>(initialType);
  const [forms, setForms] = useState<FormState>(initialForms);
  return (
    <ToastProvider>
      <ContentForms
        type={type}
        setType={setType}
        forms={forms}
        patch={setForms}
        onUndoPreset={onUndoPreset}
      />
    </ToastProvider>
  );
}

describe("ContentForms component", () => {
  const forms: FormState = { ...DEFAULT_FORMS };
  const setType = vi.fn();
  const patch = vi.fn();

  afterEach(() => {
    vi.useRealTimers();
    MotionGlobalConfig.skipAnimations = false;
  });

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

  it("shows an Undo toast on quick ideas click and restores previous type and values", () => {
    const onUndoPreset = vi.fn();
    render(
      <StatefulContentForms
        initialType="url"
        initialForms={{ ...DEFAULT_FORMS, url: "https://my-custom-site.example" }}
        onUndoPreset={onUndoPreset}
      />,
    );

    expect(screen.getByDisplayValue("https://my-custom-site.example")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Home Wi-Fi" }));

    // Switched to Wi-Fi preset
    expect(screen.getByDisplayValue("Home-Sweet-Home")).toBeInTheDocument();
    const statusRegion = screen.getByRole("status");
    const undoBtn = screen.getByRole("button", { name: "Undo" });
    expect(statusRegion).toContainElement(undoBtn);

    // Clicking Undo restores previous type and field values
    fireEvent.click(undoBtn);
    expect(screen.getByDisplayValue("https://my-custom-site.example")).toBeInTheDocument();
    expect(onUndoPreset).toHaveBeenCalledWith(
      "url",
      expect.objectContaining({ url: "https://my-custom-site.example" }),
    );
  });

  it("shows an Undo toast on Surprise me! click and restores previous fields", () => {
    render(
      <StatefulContentForms
        initialType="wifi"
        initialForms={{
          ...DEFAULT_FORMS,
          wifi: { ssid: "Office-Net", password: "secret", encryption: "WPA", hidden: false },
        }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Surprise me!/i }));
    expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();

    // Clicking Undo restores Wi-Fi fields
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByDisplayValue("Office-Net")).toBeInTheDocument();
  });

  it("auto-dismisses Undo toast after 6000ms", async () => {
    MotionGlobalConfig.skipAnimations = true;
    vi.useFakeTimers();
    render(<StatefulContentForms initialType="url" />);

    fireEvent.click(screen.getByRole("button", { name: /Surprise me!/i }));
    expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();

    // Still visible before 6000ms
    await act(async () => {
      vi.advanceTimersByTime(5500);
    });
    expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();

    // Auto-dismisses at 6000ms
    await act(async () => {
      vi.advanceTimersByTime(600);
    });
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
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
