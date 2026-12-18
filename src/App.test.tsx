import { describe, it, expect } from "vitest";
import { render, screen, act } from "@testing-library/react";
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

  it("resets style changes to defaults from StylePanel header and shows a toast", async () => {
    const user = userEvent.setup();
    render(<App />);
    await act(async () => {});

    // Change colour preset
    await user.click(screen.getByRole("button", { name: "Hot red" }));
    expect(screen.getByLabelText("Code colour hex value")).toHaveValue("#c22e12");

    // Click Reset style
    await user.click(screen.getByRole("button", { name: /Reset style/i }));
    expect(screen.getByLabelText("Code colour hex value")).toHaveValue("#1c1c1a");
    expect(screen.getByText("Style reset to defaults")).toBeInTheDocument();
  });
});
