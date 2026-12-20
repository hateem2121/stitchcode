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

  it("supports Contact card mode with Sample vCard CSV, auto-mapped columns, and partial validation reporting", async () => {
    const createUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:batch-vcard");
    const revokeUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

    render(
      <ToastProvider>
        <BatchPanel style={DEFAULT_STYLE} />
      </ToastProvider>,
    );

    const vcardRadio = screen.getByRole("radio", { name: "Contact card" });
    fireEvent.click(vcardRadio);
    expect(vcardRadio).toHaveAttribute("aria-checked", "true");

    // Sample CSV button adapts to vCard mode and downloads template
    const sampleBtn = screen.getByRole("button", { name: /Sample vCard CSV/i });
    fireEvent.click(sampleBtn);
    expect(createUrlSpy).toHaveBeenCalledTimes(1);

    // Load 3-row demo loads vCard demo and auto-maps all vCard selects
    fireEvent.click(screen.getByRole("button", { name: /Load 3-row demo/i }));
    expect(screen.getByText(/3 rows ready/i)).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "First name" })).toHaveTextContent("1 · first_name");
    expect(screen.getByRole("combobox", { name: "Last name" })).toHaveTextContent("2 · last_name");
    expect(screen.getByRole("combobox", { name: "Company" })).toHaveTextContent("3 · org");
    expect(screen.getByRole("combobox", { name: "Job title" })).toHaveTextContent("4 · title");
    expect(screen.getByRole("combobox", { name: "Phone" })).toHaveTextContent("5 · phone");
    expect(screen.getByRole("combobox", { name: "Email" })).toHaveTextContent("6 · email");
    expect(screen.getByRole("combobox", { name: "Website" })).toHaveTextContent("7 · website");

    // Paste CSV with 1 valid row and 2 invalid rows (missing name + bad email)
    const mixedVcardCsv = [
      "first_name,last_name,org,title,phone,email,website",
      "Ada,Lovelace,Code Club,Inventor,+442079460000,ada@codeclub.io,https://codeclub.io",
      ",,No Name Inc,Engineer,,noname@example.com,",
      "Grace,Hopper,Naval Lab,Admiral,,not-an-email,",
    ].join("\n");
    fireEvent.change(screen.getByLabelText(/CSV or TSV batch input/i), {
      target: { value: mixedVcardCsv },
    });

    fireEvent.click(screen.getByRole("button", { name: /Build & download ZIP/i }));
    await waitFor(() => {
      expect(screen.getByText(/1 of 3 generated/i)).toBeInTheDocument();
      expect(screen.getByText(/Add at least a first or last name/i)).toBeInTheDocument();
      expect(screen.getByText(/The contact email looks invalid/i)).toBeInTheDocument();
    });

    createUrlSpy.mockRestore();
    revokeUrlSpy.mockRestore();
  });

  it("supports Wi-Fi network mode with Sample Wi-Fi CSV, auto-mapped columns, and validation errors", async () => {
    const createUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:batch-wifi");
    const revokeUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

    render(
      <ToastProvider>
        <BatchPanel style={DEFAULT_STYLE} />
      </ToastProvider>,
    );

    const wifiRadio = screen.getByRole("radio", { name: "Wi-Fi network" });
    fireEvent.click(wifiRadio);
    expect(wifiRadio).toHaveAttribute("aria-checked", "true");

    const sampleBtn = screen.getByRole("button", { name: /Sample Wi-Fi CSV/i });
    fireEvent.click(sampleBtn);
    expect(createUrlSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: /Load 3-row demo/i }));
    expect(screen.getByText(/3 rows ready/i)).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Network name (SSID)" })).toHaveTextContent("1 · ssid");
    expect(screen.getByRole("combobox", { name: "Password" })).toHaveTextContent("2 · password");
    expect(screen.getByRole("combobox", { name: "Encryption column" })).toHaveTextContent("3 · encryption");
    expect(screen.getByRole("combobox", { name: "Default encryption" })).toHaveTextContent("WPA / WPA2");
    expect(screen.getByRole("combobox", { name: "Hidden network" })).toHaveTextContent("4 · hidden");

    // Paste CSV with valid WPA, valid open network, missing password, and empty SSID
    const mixedWifiCsv = [
      "ssid,password,encryption,hidden",
      "Suite-101,SunnyStay2027,WPA,false",
      "Lobby-Open,,open,false",
      "Suite-102,,WPA,false",
      ",Secret123,WPA,false",
    ].join("\n");
    fireEvent.change(screen.getByLabelText(/CSV or TSV batch input/i), {
      target: { value: mixedWifiCsv },
    });

    fireEvent.click(screen.getByRole("button", { name: /Build & download ZIP/i }));
    await waitFor(() => {
      expect(screen.getByText(/2 of 4 generated/i)).toBeInTheDocument();
      expect(screen.getByText(/Password required for WPA \/ WEP/i)).toBeInTheDocument();
      expect(screen.getByText(/Network name \(SSID\) is required/i)).toBeInTheDocument();
    });

    createUrlSpy.mockRestore();
    revokeUrlSpy.mockRestore();
  });
});
