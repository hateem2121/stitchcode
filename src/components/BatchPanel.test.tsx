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

  it("associates the Resolver domain label with its text input in GS1 mode", () => {
    render(
      <ToastProvider>
        <BatchPanel style={DEFAULT_STYLE} />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /GS1 hangtag demo/i }));

    const resolverInput = screen.getByLabelText(/Resolver domain/i);
    expect(resolverInput).toHaveAttribute("type", "text");
    expect(resolverInput).toHaveValue("id.example.com");

    fireEvent.change(resolverInput, { target: { value: "id.stitchcode.test" } });
    expect(resolverInput).toHaveValue("id.stitchcode.test");
  });
});
