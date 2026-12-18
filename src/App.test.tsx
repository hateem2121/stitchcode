import { describe, it, expect } from "vitest";
import { render, screen, act } from "@testing-library/react";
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

  it("exposes crawlable relative links to every B2B landing page in header and footer", async () => {
    render(<App />);
    await act(async () => {});

    const expectedHrefs = [
      "./sportswear-hangtag-qr/",
      "./garment-care-label-qr/",
      "./digital-product-passport-qr/",
      "./textile-substrate-qr-proofing/",
    ];

    const links = screen.getAllByRole("link");
    for (const href of expectedHrefs) {
      const matching = links.filter((el) => el.getAttribute("href") === href);
      // Present in both header primary nav and footer guide nav
      expect(matching.length).toBeGreaterThanOrEqual(2);
    }
  });
});
