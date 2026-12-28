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

  it("allows selecting EPS format and generates a batch ZIP of EPS files", async () => {
    const createUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:batch-eps");
    const revokeUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const genSpy = vi.spyOn(batchMod, "generateBatchZip");

    render(
      <ToastProvider>
        <BatchPanel style={{ ...DEFAULT_STYLE, pdfWidthMm: 45, pdfCropMarks: true }} />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Load 3-row demo/i }));
    const epsRadio = screen.getByRole("radio", { name: "EPS" });
    fireEvent.click(epsRadio);
    expect(epsRadio).toHaveAttribute("aria-checked", "true");

    fireEvent.click(screen.getByRole("button", { name: /Build & download ZIP/i }));
    await waitFor(() => {
      expect(screen.getByText(/3 of 3 generated/i)).toBeInTheDocument();
    });
    expect(genSpy).toHaveBeenCalledWith(
      expect.any(Array),
      expect.any(Object),
      expect.objectContaining({ pdfWidthMm: 45, pdfCropMarks: true }),
      expect.objectContaining({ format: "eps" }),
    );

    genSpy.mockRestore();
    createUrlSpy.mockRestore();
    revokeUrlSpy.mockRestore();
  });

  it("exposes Variant and Expiry selectors in Batch GS1 mode, validates domain inline, and reports per-row expiry errors", async () => {
    const createUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:batch-gs1");
    const revokeUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

    render(
      <ToastProvider>
        <BatchPanel style={DEFAULT_STYLE} />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /GS1 hangtag demo/i }));
    expect(screen.getByText(/Product variant/i)).toBeInTheDocument();
    expect(screen.getByText(/Expiry date/i)).toBeInTheDocument();
    expect(screen.queryByText(/AI 10|AI 21/i)).not.toBeInTheDocument();

    // Clearing or entering an invalid domain shows an inline error immediately and disables export
    const domainInput = screen.getByLabelText(/Brand website domain/i);
    const buildBtn = screen.getByRole("button", { name: /Build & download ZIP/i });
    expect(buildBtn).toBeEnabled();

    fireEvent.change(domainInput, { target: { value: "" } });
    expect(domainInput).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("alert")).toHaveTextContent(/brand website domain/i);
    expect(buildBtn).toBeDisabled();

    fireEvent.change(domainInput, { target: { value: "not a domain" } });
    expect(screen.getByRole("alert")).toHaveTextContent(/valid website domain/i);
    expect(buildBtn).toBeDisabled();

    // Restore valid domain and inject a row with an impossible calendar date
    fireEvent.change(domainInput, { target: { value: "id.example.com" } });
    expect(buildBtn).toBeEnabled();

    const csvWithBadDate = [
      "gtin,variant,lot,serial,expiry,caption",
      "9506000134352,AW26,LOT42,SN0001,2028-02-29,SCAN HANGTAG",
      "9506000134352,AW26,LOT42,SN0002,2027-02-30,SCAN HANGTAG",
    ].join("\n");
    fireEvent.change(screen.getByLabelText(/CSV or TSV batch input/i), {
      target: { value: csvWithBadDate },
    });

    fireEvent.click(buildBtn);
    await waitFor(() => {
      expect(screen.getByText(/1 of 2 generated/i)).toBeInTheDocument();
      expect(
        screen.getByText("https://id.example.com/01/09506000134352/22/AW26/10/LOT42/21/SN0001?17=280229"),
      ).toBeInTheDocument();
      expect(screen.getByText(/valid calendar date/i)).toBeInTheDocument();
    });

    createUrlSpy.mockRestore();
    revokeUrlSpy.mockRestore();
  });

  it("blocks Batch GS1 export on query strings and dotless hosts, and recovers via one-click cleanup", () => {
    render(
      <ToastProvider>
        <BatchPanel style={DEFAULT_STYLE} />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /GS1 hangtag demo/i }));
    const domainInput = screen.getByLabelText(/Brand website domain/i);
    const buildBtn = screen.getByRole("button", { name: /Build & download ZIP/i });

    // Query string blocks export and offers one-click cleanup
    fireEvent.change(domainInput, { target: { value: "https://brand.com/products?ref=qr" } });
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Remove the query string (?ref=qr) from your brand domain.");
    expect(domainInput).toHaveAttribute("aria-invalid", "true");
    expect(domainInput).toHaveAttribute("aria-describedby", alert.id);
    expect(buildBtn).toBeDisabled();

    const cleanupBtn = screen.getByRole("button", { name: "Use https://brand.com/products" });
    fireEvent.click(cleanupBtn);
    expect(domainInput).toHaveValue("https://brand.com/products");
    expect(domainInput).not.toHaveAttribute("aria-invalid");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(buildBtn).toBeEnabled();

    // Dotless host blocks export with no cleanup button
    fireEvent.change(domainInput, { target: { value: "notadomain" } });
    expect(screen.getByRole("alert")).toHaveTextContent(/full domain name with a dot/i);
    expect(domainInput).toHaveAttribute("aria-invalid", "true");
    expect(screen.queryByRole("button", { name: /^Use /i })).not.toBeInTheDocument();
    expect(buildBtn).toBeDisabled();
  });

  it("stacks Payload mode and Export format into full-width rows and emits active sample row snapshots", () => {
    const onPreviewChange = vi.fn();
    const onSampleRowIndexChange = vi.fn();
    const { rerender } = render(
      <ToastProvider>
        <BatchPanel
          style={DEFAULT_STYLE}
          sampleRowIndex={0}
          onSampleRowIndexChange={onSampleRowIndexChange}
          onPreviewChange={onPreviewChange}
        />
      </ToastProvider>,
    );

    expect(onPreviewChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ hasRows: false, totalRows: 0, payload: "" }),
    );

    fireEvent.click(screen.getByRole("button", { name: /Load 3-row demo/i }));
    expect(onSampleRowIndexChange).toHaveBeenCalledWith(0);
    expect(onPreviewChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        hasRows: true,
        rowIndex: 0,
        totalRows: 3,
        filename: "TEE-BLK-S",
        payload: "https://example.com/tag/TEE-BLK-S",
        captionOverride: "SCAN FOR CARE",
        error: null,
      }),
    );

    // Payload mode and Export format should be stacked rather than paired in sm:grid-cols-2
    const payloadGroup = screen.getByRole("radiogroup", { name: /Payload mode/i });
    const exportGroup = screen.getByRole("radiogroup", { name: /Export format/i });
    const sharedWrapper = payloadGroup.parentElement?.parentElement;
    expect(sharedWrapper).toBe(exportGroup.parentElement?.parentElement);
    expect(sharedWrapper?.className).not.toContain("sm:grid-cols-2");

    // Advancing sampleRowIndex resolves row 3 with its caption override
    rerender(
      <ToastProvider>
        <BatchPanel
          style={DEFAULT_STYLE}
          sampleRowIndex={2}
          onSampleRowIndexChange={onSampleRowIndexChange}
          onPreviewChange={onPreviewChange}
        />
      </ToastProvider>,
    );
    expect(onPreviewChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        hasRows: true,
        rowIndex: 2,
        totalRows: 3,
        filename: "HOODIE-OLV-L",
        payload: "https://example.com/tag/HOODIE-OLV-L",
        captionOverride: "AUTHENTICITY",
        error: null,
      }),
    );
  });

  it("skips onPreviewChange when editing a non-previewed row and emits when editing the previewed row", () => {
    const onPreviewChange = vi.fn();
    render(
      <ToastProvider>
        <BatchPanel
          style={DEFAULT_STYLE}
          sampleRowIndex={0}
          onPreviewChange={onPreviewChange}
        />
      </ToastProvider>,
    );

    const textarea = screen.getByLabelText(/CSV or TSV batch input/i);
    const initialCsv = [
      "sku,url,caption",
      "SKU-0,https://example.com/0,CAP-0",
      "SKU-1,https://example.com/1,CAP-1",
      "SKU-2,https://example.com/2,CAP-2",
    ].join("\n");

    fireEvent.change(textarea, { target: { value: initialCsv } });
    expect(onPreviewChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        hasRows: true,
        rowIndex: 0,
        totalRows: 3,
        filename: "SKU-0",
        payload: "https://example.com/0",
      }),
    );

    onPreviewChange.mockClear();

    // Editing row 2 while previewing row 0 leaves the preview snapshot unchanged -> no emission
    const editedOtherRow = [
      "sku,url,caption",
      "SKU-0,https://example.com/0,CAP-0",
      "SKU-1,https://example.com/1,CAP-1",
      "SKU-2-UPDATED,https://example.com/2-updated,CAP-2",
    ].join("\n");
    fireEvent.change(textarea, { target: { value: editedOtherRow } });
    expect(onPreviewChange).not.toHaveBeenCalled();

    // Editing row 0 while previewing row 0 changes the preview snapshot -> emits update
    const editedPreviewedRow = [
      "sku,url,caption",
      "SKU-0,https://example.com/0-updated,CAP-0",
      "SKU-1,https://example.com/1,CAP-1",
      "SKU-2-UPDATED,https://example.com/2-updated,CAP-2",
    ].join("\n");
    fireEvent.change(textarea, { target: { value: editedPreviewedRow } });
    expect(onPreviewChange).toHaveBeenCalledTimes(1);
    expect(onPreviewChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        hasRows: true,
        rowIndex: 0,
        totalRows: 3,
        filename: "SKU-0",
        payload: "https://example.com/0-updated",
      }),
    );
  });

  it("supports keyboard row selection in the preview table and shows a Caption Frame warning when captions are mapped with frameStyle=none", () => {
    const onSampleRowIndexChange = vi.fn();
    const setStyle = vi.fn();
    render(
      <ToastProvider>
        <BatchPanel
          style={{ ...DEFAULT_STYLE, frameStyle: "none" }}
          setStyle={setStyle}
          sampleRowIndex={0}
          onSampleRowIndexChange={onSampleRowIndexChange}
        />
      </ToastProvider>,
    );

    const textarea = screen.getByLabelText(/CSV or TSV batch input/i);
    fireEvent.change(textarea, {
      target: {
        value: [
          "sku,url,caption,extra1,extra2,extra3,extra4",
          "SKU-1,https://example.com/1,CAP-1,a,b,c,d",
          "SKU-2,https://example.com/2,CAP-2,e,f,g,h",
        ].join("\n"),
      },
    });

    // Shows "+2 more cols" badge when table has >5 columns (7 total -> +2 more cols)
    expect(screen.getByText(/\+2 more cols/i)).toBeInTheDocument();

    // Caption warning appears because frameStyle is "none" and offers one-click Bottom frame enable
    expect(screen.getByText(/Frame is currently Off/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Turn on Bottom frame/i }));
    expect(setStyle).toHaveBeenCalled();

    // Preview table rows are keyboard-focusable and activate on Enter/Space
    const row2 = screen.getByText("SKU-2").closest("tr")!;
    expect(row2).toHaveAttribute("tabindex", "0");
    fireEvent.keyDown(row2, { key: "Enter" });
    expect(onSampleRowIndexChange).toHaveBeenCalledWith(1);
  });
});
