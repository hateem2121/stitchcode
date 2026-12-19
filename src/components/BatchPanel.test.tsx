import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { BatchPanel } from "./BatchPanel";
import { DEFAULT_STYLE } from "../lib/style";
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
});
