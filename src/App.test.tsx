import { describe, it, expect } from "vitest";
import { render, screen, act, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App";
import { DEFAULT_STYLE } from "./lib/style";
import { DEFAULT_FORMS } from "./lib/payloads";
import { openVault, vaultSet, __resetVaultForTests } from "./lib/crypto";

describe("App component smoke tests", () => {
  it("renders main header, navigation, and studio section", async () => {
    render(<App />);
    // flush the async history load (and its state updates) inside act()
    await act(async () => {});

    // Check title and badges
    expect(screen.getByText("QR code studio")).toBeInTheDocument();
    expect(screen.getByText("no signup")).toBeInTheDocument();
    expect(screen.getByText("works offline")).toBeInTheDocument();

    // Check payload type tabs
    expect(screen.getByText("Link")).toBeInTheDocument();
    expect(screen.getByText("Text")).toBeInTheDocument();
    expect(screen.getByText("Wi-Fi")).toBeInTheDocument();
    expect(screen.getByText("Card")).toBeInTheDocument();
    expect(screen.getByText("Email")).toBeInTheDocument();
    expect(screen.getByText("Message")).toBeInTheDocument();
    expect(screen.getByText("Phone")).toBeInTheDocument();
  });

  it("loads legacy history items without transparentBg and restores transparentBg builds", async () => {
    const user = userEvent.setup();
    __resetVaultForTests();
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase("stitchcode-vault");
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    });
    const status = await openVault();
    expect(status).toBe("ready");
    const { transparentBg: _omit, ...legacyStyle } = DEFAULT_STYLE;
    void _omit;
    await vaultSet("history", [
      {
        id: "transparent-build",
        ts: Date.now() - 1000,
        type: "url",
        forms: DEFAULT_FORMS,
        style: { ...DEFAULT_STYLE, fg: "#16336f", transparentBg: true },
        payload: "https://stitchcode.run/transparent",
      },
      {
        id: "legacy-build",
        ts: Date.now() - 5000,
        type: "url",
        forms: DEFAULT_FORMS,
        style: legacyStyle,
        payload: "https://stitchcode.run/legacy",
      },
    ]);

    render(<App />);
    const restoreButtons = await waitFor(
      () => {
        const btns = screen.getAllByTitle("Restore this build");
        expect(btns.length).toBeGreaterThanOrEqual(2);
        return btns;
      },
      { timeout: 5000 },
    );

    const toggle = screen.getByRole("checkbox", { name: /transparent background/i });
    Element.prototype.scrollIntoView = () => {};

    // Restore transparent build -> checkbox becomes checked
    await user.click(restoreButtons[0]);
    expect(toggle).toBeChecked();

    // Restore legacy build without transparentBg -> defaults to false without error
    await user.click(restoreButtons[1]);
    expect(toggle).not.toBeChecked();
  }, 15_000);
});
