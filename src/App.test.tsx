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

    // Initial URL defaults to https://stitchcode.run
    expect(screen.getByPlaceholderText("your-site.com")).toHaveValue("https://stitchcode.run");
  }, 15_000);

  it("gates exports on invalid Wi-Fi form and shows inline errors on blur", async () => {
    const user = userEvent.setup();
    render(<App />);
    await act(async () => {});

    await user.click(screen.getByRole("tab", { name: /wi-fi/i }));

    // Exports are immediately disabled for invalid Wi-Fi state
    expect(screen.getByRole("button", { name: /save image/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /save svg/i })).toBeDisabled();
    expect(screen.getByTitle("Copy to clipboard")).toBeDisabled();
    expect(screen.getByTitle("Open a ready-to-print sheet")).toBeDisabled();
    expect(screen.getByText("fix errors to export")).toBeInTheDocument();

    const ssidInput = screen.getByLabelText("Network name (SSID)");
    const passInput = screen.getByLabelText("Password");
    expect(ssidInput).not.toHaveAttribute("aria-invalid");

    fireEvent.blur(ssidInput);
    fireEvent.blur(passInput);

    expect(ssidInput).toHaveAttribute("aria-invalid", "true");
    expect(passInput).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("2 fields need fixing")).toBeInTheDocument();
  }, 15_000);

  it("does not show Plain HTTP warning for Cool site preset", async () => {
    const user = userEvent.setup();
    render(<App />);
    await act(async () => {});

    await user.click(screen.getByRole("button", { name: /cool site/i }));

    expect(screen.getByPlaceholderText("your-site.com")).toHaveValue("wikipedia.org/wiki/QR_code");
    expect(screen.queryByText(/Plain HTTP/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /save image/i })).toBeEnabled();
  }, 15_000);
});
