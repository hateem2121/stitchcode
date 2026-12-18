import { describe, it, expect } from "vitest";
import { render, screen, act, fireEvent } from "@testing-library/react";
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

  it("preserves single-code form state across Single/Bulk switches and proofs selected bulk rows", async () => {
    render(<App />);
    await act(async () => {});

    // Enter a custom URL in Single mode
    const urlInput = screen.getByPlaceholderText("your-site.com") as HTMLInputElement;
    fireEvent.change(urlInput, { target: { value: "https://my-single-link.example" } });
    expect(urlInput.value).toBe("https://my-single-link.example");

    // Switch to Bulk mode
    fireEvent.click(screen.getByRole("radio", { name: "Bulk" }));
    expect(screen.getByText("Download ZIP (PNG)")).toBeInTheDocument();
    expect(screen.getByText("Download ZIP (SVG)")).toBeInTheDocument();

    // Paste two valid URLs and one invalid URL
    const pasteBox = screen.getByPlaceholderText(/example\.com\/badge-1/i);
    fireEvent.change(pasteBox, {
      target: {
        value: "https://example.com/one\njavascript:bad\nhttps://example.com/two",
      },
    });

    expect(screen.getByText("2 valid")).toBeInTheDocument();
    expect(screen.getByText("1 error")).toBeInTheDocument();
    expect(screen.getByText(/URLs start with http/i)).toBeInTheDocument();

    // Clicking row #3 updates the active preview indicator in PreviewPanel
    fireEvent.click(screen.getByText("https://example.com/two"));
    expect(screen.getByText(/Proofing row #3 of 3/)).toBeInTheDocument();

    // Switch back to Single mode and verify original URL is preserved
    fireEvent.click(screen.getByRole("radio", { name: "Single" }));
    const restoredInput = screen.getByPlaceholderText("your-site.com") as HTMLInputElement;
    expect(restoredInput.value).toBe("https://my-single-link.example");
  }, 15000);
});
