import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ErrorBoundary } from "./ErrorBoundary";

const crashFlag = { shouldThrow: true };

function Boom() {
  if (crashFlag.shouldThrow) {
    throw new Error("Simulated studio crash");
  }
  return <div data-testid="healthy-studio">Studio healthy</div>;
}

describe("ErrorBoundary", () => {
  it("catches render errors, shows the recovery alert, and recovers when Try again is clicked", () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    crashFlag.shouldThrow = true;

    try {
      render(
        <ErrorBoundary>
          <Boom />
        </ErrorBoundary>,
      );
      expect(screen.getByRole("alert")).toBeInTheDocument();
      expect(screen.getByText(/Something went wrong in the studio/i)).toBeInTheDocument();

      crashFlag.shouldThrow = false;
      fireEvent.click(screen.getByRole("button", { name: /Try again/i }));

      expect(screen.getByTestId("healthy-studio")).toBeInTheDocument();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    } finally {
      errSpy.mockRestore();
    }
  });
});
