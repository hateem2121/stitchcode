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

  it("renders inline live sample proof with mapped captions, row stepping, caption frame bar, PDF controls, and zero-row notice", () => {
    let currentStyle = { ...DEFAULT_STYLE };
    const setStyle = vi.fn((fn: (s: typeof DEFAULT_STYLE) => typeof DEFAULT_STYLE) => {
      currentStyle = fn(currentStyle);
    });

    const { rerender } = render(
      <ToastProvider>
        <BatchPanel style={currentStyle} setStyle={setStyle} />
      </ToastProvider>,
    );

    // Header-only CSV shows amber zero-row message and keeps Build & download ZIP disabled
    fireEvent.change(screen.getByLabelText(/CSV or TSV batch input/i), {
      target: { value: "sku,url,caption" },
    });
    expect(screen.getByText(/0 data rows/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Build & download ZIP/i })).toBeDisabled();
    expect(screen.queryByTestId("batch-live-proof")).not.toBeInTheDocument();

    // Load 3-row demo -> live sample proof shows row 1 with SCAN FOR CARE in bottom frame
    fireEvent.click(screen.getByRole("button", { name: /Load 3-row demo/i }));
    const proof = screen.getByTestId("batch-live-proof");
    expect(proof).toHaveTextContent(/ROW 1 OF 3 · TEE-BLK-S\.svg/i);
    expect(proof).toHaveTextContent(/https:\/\/example\.com\/tag\/TEE-BLK-S/i);
    expect(proof.innerHTML).toContain("SCAN FOR CARE");

    // Inline caption frame notice appears when captionCol is mapped and frameStyle is none
    const captionBar = screen.getByTestId("batch-caption-frame-bar");
    expect(captionBar).toHaveTextContent(/auto-enabled for mapped captions/i);

    // Step to row 3 -> HOODIE-OLV-L with AUTHENTICITY
    const nextBtn = screen.getByRole("button", { name: /Next row/i });
    fireEvent.click(nextBtn);
    fireEvent.click(nextBtn);
    expect(proof).toHaveTextContent(/ROW 3 OF 3 · HOODIE-OLV-L\.svg/i);
    expect(proof.innerHTML).toContain("AUTHENTICITY");
    expect(nextBtn).toBeDisabled();

    // Switch caption frame to Top via quick selector
    fireEvent.click(screen.getByRole("button", { name: /^Top$/i }));
    expect(currentStyle.frameStyle).toBe("top");

    // Switch format to PDF -> reveals Vector PDF · exact mm pills and Crop marks + 3mm bleed
    fireEvent.click(screen.getByRole("radio", { name: /^PDF$/i }));
    const pdfControls = screen.getByTestId("batch-pdf-controls");
    expect(pdfControls).toHaveTextContent(/Vector PDF · exact mm/i);
    fireEvent.click(screen.getByRole("button", { name: /^75mm$/i }));
    expect(currentStyle.pdfWidthMm).toBe(75);
    fireEvent.click(screen.getByLabelText(/Crop marks \+ 3mm bleed/i));
    expect(currentStyle.pdfCropMarks).toBe(false);

    rerender(
      <ToastProvider>
        <BatchPanel style={currentStyle} setStyle={setStyle} />
      </ToastProvider>,
    );
    expect(screen.getByTestId("batch-live-proof")).toHaveTextContent(/75mm PDF · Top frame active/i);
  });
});
