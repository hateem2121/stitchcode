import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, act, fireEvent, waitFor } from "@testing-library/react";
import App from "./App";
import { openVault, vaultSet, __resetVaultForTests } from "./lib/crypto";
import { DEFAULT_FORMS } from "./lib/payloads";
import { DEFAULT_STYLE } from "./lib/style";

describe("App component & progressive disclosure", () => {
  beforeEach(async () => {
    window.localStorage.clear();
    __resetVaultForTests();
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase("stitchcode-vault");
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    });
  });

  it("renders main header, navigation, and beginner Studio mode by default (Print Pro hidden)", async () => {
    render(<App />);
    await act(async () => {});

    expect(screen.getByText("QR code studio")).toBeInTheDocument();
    expect(screen.getByText("no signup")).toBeInTheDocument();
    expect(screen.getByText("works offline")).toBeInTheDocument();

    // 7 everyday tabs visible
    for (const label of ["Link", "Text", "Wi-Fi", "Card", "Email", "Message", "Phone"]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }

    // Print Pro controls hidden in default Studio mode
    expect(screen.queryByRole("tab", { name: /GS1/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Batch CSV/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Frame & caption/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Ink spread/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Save PDF/i)).not.toBeInTheDocument();
  });

  it("unlocks Print Pro controls, persists preference, and resets cleanly back to Studio", async () => {
    render(<App />);
    await act(async () => {});

    // Switch to Print Pro
    fireEvent.click(screen.getByRole("radio", { name: /Print Pro/i }));
    expect(window.localStorage.getItem("stitchcode:mode")).toBe("pro");
    expect(screen.getByRole("tab", { name: /GS1/i })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Batch CSV/i })).toBeInTheDocument();
    expect(screen.getByText(/Frame & caption/i)).toBeInTheDocument();
    expect(screen.getByText(/Ink spread/i)).toBeInTheDocument();
    expect(screen.getByText(/Save PDF/i)).toBeInTheDocument();

    // Enter Batch CSV view, then toggle back to Studio — resets cleanly to Single + Link
    fireEvent.click(screen.getByRole("radio", { name: /Batch CSV/i }));
    expect(screen.getByText(/Load 3-row demo/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: /^Studio$/i }));
    expect(window.localStorage.getItem("stitchcode:mode")).toBe("studio");
    expect(screen.queryByText(/Load 3-row demo/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: /GS1/i })).not.toBeInTheDocument();
  });

  it("auto-activates Print Pro when restoring a saved GS1 or framed build from history", async () => {
    await openVault();
    await vaultSet("history", [
      {
        id: "hist-gs1",
        ts: Date.now() - 5000,
        type: "gs1",
        forms: {
          ...DEFAULT_FORMS,
          gs1: {
            domain: "id.runapparel.com",
            gtin: "9506000134352",
            cpv: "",
            lot: "LOT1",
            serial: "",
            expiry: "",
          },
        },
        style: { ...DEFAULT_STYLE, frameStyle: "bottom", frameText: "HANGTAG" },
        payload: "https://id.runapparel.com/01/09506000134352/10/LOT1",
      },
    ]);

    render(<App />);
    const restoreBtn = await screen.findByTitle("Restore this build");
    expect(screen.queryByRole("tab", { name: /GS1/i })).not.toBeInTheDocument();

    fireEvent.click(restoreBtn);
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: /GS1/i })).toBeInTheDocument();
    });
    expect(window.localStorage.getItem("stitchcode:mode")).toBe("pro");
  });

  it("restores a stripped legacy v1.3.0 history build missing v1.4 fields without crashing or switching to Print Pro", async () => {
    await openVault();
    const { gs1: _omitGs1, ...legacyForms } = DEFAULT_FORMS;
    void _omitGs1;
    const {
      transparentBg: _a,
      frameStyle: _b,
      frameText: _c,
      dotGain: _d,
      pdfWidthMm: _e,
      pdfCropMarks: _f,
      ...legacyStyle
    } = DEFAULT_STYLE;
    void [_a, _b, _c, _d, _e, _f];

    await vaultSet("history", [
      {
        id: "hist-legacy-130",
        ts: Date.now() - 8000,
        type: "url",
        forms: { ...legacyForms, url: "https://legacy.example.com" },
        style: legacyStyle,
        payload: "https://legacy.example.com",
      },
    ]);

    render(<App />);
    const restoreBtn = await screen.findByTitle("Restore this build");
    fireEvent.click(restoreBtn);

    await waitFor(() => {
      expect(screen.getByLabelText(/Your link/i)).toHaveValue("https://legacy.example.com");
    });
    expect(screen.queryByRole("tab", { name: /GS1/i })).not.toBeInTheDocument();
  });
});
