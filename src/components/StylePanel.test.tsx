import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { StylePanel } from "./StylePanel";
import { ToastProvider } from "./ui";
import { DEFAULT_STYLE, type StyleState } from "../lib/style";
import { ICON_GALLERY } from "../lib/iconGallery";

function Harness({ initial = DEFAULT_STYLE }: { initial?: StyleState }) {
  const [style, setStyle] = useState<StyleState>(initial);
  return (
    <ToastProvider>
      <StylePanel
        style={style}
        setStyle={setStyle}
        mergePct={style.logo ? 12 : null}
        inlaySafety={
          style.logo && (style.logoMode === "inlay" || style.logoMode === "badge")
            ? { worstBlockPct: 42, ok: true, reason: null }
            : null
        }
        inlayClamped={false}
      />
      <output data-testid="state-ec">{style.ec}</output>
      <output data-testid="state-mode">{style.logoMode}</output>
      <output data-testid="state-backdrop">{style.badgeBackdrop}</output>
      <output data-testid="state-shape">{style.badgeShape}</output>
      <output data-testid="state-has-logo">{style.logo ? "yes" : "no"}</output>
    </ToastProvider>
  );
}

describe("StylePanel — Color badge & offline icon gallery", () => {
  it("applies a quick icon in 1 click in Color badge mode, raises EC to H, and swaps monochrome controls for Backdrop & Shape", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    expect(screen.getByText("Quick icons")).toBeInTheDocument();
    expect(screen.queryByText("Try a sample")).not.toBeInTheDocument();

    // 1 click on Instagram quick icon
    await user.click(screen.getByRole("button", { name: "Use Instagram icon" }));

    expect(screen.getByTestId("state-has-logo")).toHaveTextContent("yes");
    expect(screen.getByTestId("state-mode")).toHaveTextContent("badge");
    expect(screen.getByTestId("state-ec")).toHaveTextContent("H");

    // Color badge controls visible; monochrome binarization controls hidden
    expect(screen.getByText("Backdrop")).toBeInTheDocument();
    expect(screen.getByText("Shape")).toBeInTheDocument();
    expect(screen.queryByText("How dark")).not.toBeInTheDocument();
    expect(screen.queryByText("Brightness")).not.toBeInTheDocument();
    expect(screen.queryByText("Pop")).not.toBeInTheDocument();
    expect(screen.queryByText("Fade")).not.toBeInTheDocument();
    expect(screen.queryByText("Picture style")).not.toBeInTheDocument();

    // Worst Reed-Solomon block readout is shown
    expect(screen.getByText(/Uses 42% of weakest correction block/i)).toBeInTheDocument();

    // Toggle Backdrop to None and Shape to Circle
    await user.click(screen.getByRole("radio", { name: "None" }));
    await user.click(screen.getByRole("radio", { name: "Circle" }));
    expect(screen.getByTestId("state-backdrop")).toHaveTextContent("none");
    expect(screen.getByTestId("state-shape")).toHaveTextContent("circle");
  });

  it("picks any of the 20 bundled offline icons in 2 clicks via More icons", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    // Click 1: expand gallery
    const moreBtn = screen.getByRole("button", { name: /More icons/i });
    expect(moreBtn).toHaveAttribute("aria-expanded", "false");
    await user.click(moreBtn);
    expect(moreBtn).toHaveAttribute("aria-expanded", "true");

    // All 20 icons are now rendered as buttons
    for (const icon of ICON_GALLERY) {
      expect(screen.getByRole("button", { name: `Use ${icon.label} icon` })).toBeInTheDocument();
    }

    // Click 2: select Spotify from the expanded gallery
    await user.click(screen.getByRole("button", { name: "Use Spotify icon" }));
    expect(screen.getByTestId("state-has-logo")).toHaveTextContent("yes");
    expect(screen.getByTestId("state-mode")).toHaveTextContent("badge");
    expect(screen.getByTestId("state-ec")).toHaveTextContent("H");
  });

  it("toggles Mix style between Behind the code, Into the code, and Color badge without discarding the logo", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(screen.getByRole("button", { name: "Use Link icon" }));
    expect(screen.getByTestId("state-mode")).toHaveTextContent("badge");

    // Switch to Behind the code (stitch)
    await user.click(screen.getByRole("radio", { name: "Behind the code" }));
    expect(screen.getByTestId("state-mode")).toHaveTextContent("stitch");
    expect(screen.getByTestId("state-has-logo")).toHaveTextContent("yes");
    expect(screen.getByText("How dark")).toBeInTheDocument();
    expect(screen.getByText("Picture style")).toBeInTheDocument();
    expect(screen.queryByText("Backdrop")).not.toBeInTheDocument();

    // Switch to Into the code (inlay)
    await user.click(screen.getByRole("radio", { name: "Into the code" }));
    expect(screen.getByTestId("state-mode")).toHaveTextContent("inlay");
    expect(screen.getByTestId("state-has-logo")).toHaveTextContent("yes");
    expect(screen.getByText("How dark")).toBeInTheDocument();

    // Switch back to Color badge
    await user.click(screen.getByRole("radio", { name: "Color badge" }));
    expect(screen.getByTestId("state-mode")).toHaveTextContent("badge");
    expect(screen.getByTestId("state-has-logo")).toHaveTextContent("yes");
    expect(screen.getByText("Backdrop")).toBeInTheDocument();
    expect(screen.queryByText("How dark")).not.toBeInTheDocument();
  });
});
