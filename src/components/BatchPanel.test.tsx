import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { BatchPanel } from "./BatchPanel";
import { DEFAULT_STYLE } from "../lib/style";
import * as batchMod from "../lib/batch";
import { ToastProvider } from "./ui";

describe("BatchPanel component", () => {
  it("loads 3-row demo CSV, displays column mapping, and generates a ZIP download", async () => {
    const createUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:batch-test");
    const revokeUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

    render(
      <ToastProvider>
        <BatchPanel style={DEFAULT_STYLE} />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Load 3-row demo/i }));
    expect(screen.getByText(/3 rows ready/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Build & download ZIP/i }));
    await waitFor(() => {
      expect(screen.getByText(/3 of 3 generated/i)).toBeInTheDocument();
    });

    expect(createUrlSpy).toHaveBeenCalled();
    createUrlSpy.mockRestore();
    revokeUrlSpy.mockRestore();
  });

  it("exposes Caption override in GS1 mode, warns on >500-row truncation, and surfaces decode failures in the report", async () => {
    const createUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:batch-warn");
    const revokeUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

    render(
      <ToastProvider>
        <BatchPanel style={DEFAULT_STYLE} />
      </ToastProvider>,
    );

    // GS1 demo must render Caption override control so user can see/change bound column
    fireEvent.click(screen.getByRole("button", { name: /GS1 hangtag demo/i }));
    expect(screen.getByText(/Caption override/i)).toBeInTheDocument();

    // Pasting > 500 rows shows an explicit truncation warning
    const bigCsv = [
      "sku,url",
      ...Array.from({ length: 505 }, (_, i) => `SKU-${i},https://example.com/${i}`),
    ].join("\n");
    fireEvent.change(screen.getByLabelText(/CSV or TSV batch input/i), {
      target: { value: bigCsv },
    });
    expect(screen.getByText(/capped at 500/i)).toBeInTheDocument();

    // Batch report visibly flags rows whose decode verification failed
    const genSpy = vi.spyOn(batchMod, "generateBatchZip").mockResolvedValueOnce({
      zip: new Uint8Array([0x50, 0x4b, 0x05, 0x06]),
      results: [
        { index: 1, filename: "ok-tag", payload: "https://example.com/1", status: "ok", decoded: "pass" },
        { index: 2, filename: "bad-scan", payload: "https://example.com/2", status: "ok", decoded: "fail" },
      ],
    });
    fireEvent.click(screen.getByRole("button", { name: /Load 3-row demo/i }));
    fireEvent.click(screen.getByRole("button", { name: /Build & download ZIP/i }));
    await waitFor(() => {
      expect(screen.getByText(/1 scan failed/i)).toBeInTheDocument();
      expect(screen.getByText(/^scan failed$/i)).toBeInTheDocument();
    });

    genSpy.mockRestore();
    createUrlSpy.mockRestore();
    revokeUrlSpy.mockRestore();
  });

  it("shows synced PDF size and crop-mark controls when format is PDF and displays the auto-frame caption hint", () => {
    let currentStyle = { ...DEFAULT_STYLE };
    const setStyle = vi.fn((fn: (s: typeof DEFAULT_STYLE) => typeof DEFAULT_STYLE) => {
      currentStyle = fn(currentStyle);
    });
    const onSampleChange = vi.fn();

    const { rerender } = render(
      <ToastProvider>
        <BatchPanel style={currentStyle} setStyle={setStyle} onSampleChange={onSampleChange} />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Load 3-row demo/i }));

    // Demo maps caption column while frameStyle is "none" -> inline auto-frame hint is shown
    expect(screen.getByText(/Mapped captions auto-enable the Bottom frame\./i)).toBeInTheDocument();
    expect(onSampleChange).toHaveBeenLastCalledWith({
      rowIndex: 1,
      filename: "TEE-BLK-S",
      payload: "https://example.com/tag/TEE-BLK-S",
      caption: "SCAN FOR CARE",
    });

    // PDF controls are hidden while format is SVG
    expect(screen.queryByText(/Vector PDF · exact mm/i)).not.toBeInTheDocument();

    // Switch export format to PDF -> 25mm..100mm buttons & crop marks checkbox appear
    fireEvent.click(screen.getByRole("radio", { name: /^PDF$/i }));
    expect(screen.getByText(/Vector PDF · exact mm/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "50mm" })).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByRole("button", { name: "75mm" }));
    expect(currentStyle.pdfWidthMm).toBe(75);

    fireEvent.click(screen.getByLabelText(/Crop marks \+ 3mm bleed/i));
    expect(currentStyle.pdfCropMarks).toBe(false);

    // Hint hides when user explicitly selects a frame style
    rerender(
      <ToastProvider>
        <BatchPanel
          style={{ ...currentStyle, frameStyle: "top" }}
          setStyle={setStyle}
          onSampleChange={onSampleChange}
        />
      </ToastProvider>,
    );
    expect(
      screen.queryByText(/Mapped captions auto-enable the Bottom frame\./i),
    ).not.toBeInTheDocument();
  });

  it("populates the batch table when a CSV file is dropped onto the input area", async () => {
    render(
      <ToastProvider>
        <BatchPanel style={DEFAULT_STYLE} />
      </ToastProvider>,
    );

    const csvContent = "sku,url,caption\nDROP-01,https://example.com/drop-1,DROP CAPTION";
    const file = new File([csvContent], "dropped.csv", { type: "text/csv" });
    const textarea = screen.getByLabelText(/CSV or TSV batch input/i);

    fireEvent.dragOver(textarea, { dataTransfer: { files: [file] } });
    fireEvent.drop(textarea, { dataTransfer: { files: [file] } });

    await waitFor(() => {
      expect(textarea).toHaveValue(csvContent);
    });
    expect(screen.getByText(/1 row ready \(CSV\)/i)).toBeInTheDocument();
  });
});
