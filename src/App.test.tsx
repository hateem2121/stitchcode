import { describe, it, expect } from "vitest";
import { render, screen, act, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App";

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

  it("keeps empty Wi-Fi form clean and blocks QR generation until valid", async () => {
    const user = userEvent.setup();
    render(<App />);
    await act(async () => {});

    await user.click(screen.getByRole("tab", { name: /Wi-Fi/i }));

    // Empty form: no error alert, empty preview prompt, exports disabled
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(
      screen.getByText("Fill in the form and your code appears here instantly."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Save image/i })).toBeDisabled();

    // Partial form (SSID only, WPA requires password): inline + preview alerts, exports disabled
    const ssidInput = screen.getByPlaceholderText("Studio-Guest");
    fireEvent.change(ssidInput, { target: { value: "Studio-Guest" } });

    const alerts = screen.getAllByRole("alert");
    expect(alerts.length).toBe(2);
    for (const alert of alerts) {
      expect(alert).toHaveTextContent("Password required for WPA / WEP");
    }
    expect(screen.getByRole("button", { name: /Save image/i })).toBeDisabled();

    // Switching to Open Wi-Fi makes SSID-only valid and enables exports
    await user.click(screen.getByRole("button", { name: "Open" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Save image/i })).toBeEnabled();
  });

  it("surfaces rejected URL scheme errors without Plain HTTP warning and disables exports", async () => {
    render(<App />);
    await act(async () => {});

    const urlInput = screen.getByPlaceholderText("your-site.com");
    fireEvent.change(urlInput, { target: { value: "javascript:alert(1)" } });

    const alerts = screen.getAllByRole("alert");
    expect(alerts.length).toBe(2);
    for (const alert of alerts) {
      expect(alert).toHaveTextContent("URLs start with http:// or https://");
    }
    expect(screen.queryByText(/Plain HTTP/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Save image/i })).toBeDisabled();
  });

  it("handles bare domains (Cool site preset) without Plain HTTP warning and warns on explicit http://", async () => {
    const user = userEvent.setup();
    render(<App />);
    await act(async () => {});

    await user.click(screen.getByRole("button", { name: /Cool site/i }));
    expect(screen.getByPlaceholderText("your-site.com")).toHaveValue("wikipedia.org/wiki/QR_code");
    expect(screen.queryByText(/Plain HTTP/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Save image/i })).toBeEnabled();

    const urlInput = screen.getByPlaceholderText("your-site.com");
    fireEvent.change(urlInput, { target: { value: "http://example.com" } });
    expect(screen.getByText(/Plain HTTP/i)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Save image/i })).toBeEnabled();
  });
});
