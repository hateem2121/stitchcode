import { useState } from "react";
import { describe, it, expect } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { StylePanel } from "./StylePanel";
import { DEFAULT_STYLE, type StyleState } from "../lib/style";
import { ToastProvider } from "./ui";

const TEST_LOGO = "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>";

function StatefulStylePanel({ initialLogo }: { initialLogo: string | null }) {
  const [style, setStyle] = useState<StyleState>({ ...DEFAULT_STYLE, logo: initialLogo });
  return (
    <ToastProvider>
      <StylePanel style={style} setStyle={setStyle} mergePct={null} />
    </ToastProvider>
  );
}

describe("StylePanel logo removal undo", () => {
  it("removes logo and restores it when clicking Undo in the toast", async () => {
    render(<StatefulStylePanel initialLogo={TEST_LOGO} />);

    expect(screen.getByAltText("Logo merged into the code")).toHaveAttribute("src", TEST_LOGO);

    fireEvent.click(screen.getByRole("button", { name: /Remove/i }));
    expect(screen.queryByAltText("Logo merged into the code")).not.toBeInTheDocument();

    const undoBtn = screen.getByRole("button", { name: "Undo" });
    expect(undoBtn).toBeInTheDocument();

    fireEvent.click(undoBtn);
    expect(screen.getByAltText("Logo merged into the code")).toHaveAttribute("src", TEST_LOGO);
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
    });
  });
});
