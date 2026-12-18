import { describe, it, expect } from "vitest";
import { render, screen, act, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App";
import { THEMES } from "./lib/themes";

describe("App component smoke tests", () => {
  it("renders main header, navigation, studio section, and default stitchcode.run URL", async () => {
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

    // Default URL is https://stitchcode.run
    const urlInput = screen.getByPlaceholderText("your-site.com");
    expect(urlInput).toHaveValue("https://stitchcode.run");
    expect(screen.getByRole("button", { name: /Save image/i })).not.toBeDisabled();
  });

  it("gates QR generation and disables exports when switching to empty Wi-Fi tab", async () => {
    const user = userEvent.setup();
    render(<App />);
    await act(async () => {});

    await user.click(screen.getByRole("tab", { name: /Wi-Fi/i }));

    expect(screen.getByText("Needs input")).toBeInTheDocument();
    expect(screen.getByText("2 fields needed")).toBeInTheDocument();
    expect(screen.getAllByText("Network name (SSID) is required").length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText("Password required for WPA / WEP").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole("button", { name: /Save image/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Save SVG/i })).toBeDisabled();
  });

  it("shows validation error for ftp:// URL and hides Plain HTTP warning for Cool site", async () => {
    const user = userEvent.setup();
    render(<App />);
    await act(async () => {});

    const urlInput = screen.getByPlaceholderText("your-site.com");
    fireEvent.change(urlInput, { target: { value: "ftp://example.com" } });

    expect(screen.getAllByText("URLs start with http:// or https://").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Needs input")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Save image/i })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: /Cool site/i }));
    expect(urlInput).toHaveValue("wikipedia.org/wiki/QR_code");
    expect(screen.queryByText(/Plain HTTP/i)).not.toBeInTheDocument();
    expect(screen.queryByText("Needs input")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Save image/i })).not.toBeDisabled();
  });

  it("uses plain user-facing copy with no legacy branding or internal jargon", async () => {
    render(<App />);
    await act(async () => {});

    const bodyText = document.body.textContent ?? "";
    expect(bodyText).not.toMatch(/qrsmith\.studio/i);
    expect(bodyText).not.toMatch(/AES-256-GCM/i);
    expect(bodyText).not.toMatch(/PBKDF2/i);
    expect(bodyText).not.toMatch(/obfuscat/i);
    expect(bodyText).not.toMatch(/\bInlay\b/);
    expect(bodyText).not.toMatch(/Stitch mode/i);
    expect(bodyText).not.toMatch(/\bMP-\d+/);

    for (const theme of THEMES) {
      expect(theme.name).not.toMatch(/MP-\d+/);
      expect(theme.tag).not.toMatch(/MP-\d+/);
    }
  });
});
