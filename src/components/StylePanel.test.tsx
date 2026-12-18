import { useState } from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StylePanel } from "./StylePanel";
import { DEFAULT_STYLE, type StyleState } from "../lib/style";
import { SAMPLE_LOGO_URL } from "../lib/sample";
import { ToastProvider } from "./ui";

function ControlledStylePanel({
  initial = DEFAULT_STYLE,
  mergePct = null,
  logoWarning = null,
  onResetStyle,
  onStateChange,
}: {
  initial?: StyleState;
  mergePct?: number | null;
  logoWarning?: string | null;
  onResetStyle?: () => void;
  onStateChange?: (s: StyleState) => void;
}) {
  const [style, setStyleRaw] = useState<StyleState>(initial);
  const setStyle = (fn: (s: StyleState) => StyleState) => {
    setStyleRaw((prev) => {
      const next = fn(prev);
      onStateChange?.(next);
      return next;
    });
  };
  return (
    <ToastProvider>
      <StylePanel
        style={style}
        setStyle={setStyle}
        mergePct={mergePct}
        logoWarning={logoWarning}
        onResetStyle={onResetStyle}
      />
    </ToastProvider>
  );
}

describe("StylePanel component", () => {
  it("keeps Advanced print settings collapsed by default and omits Picture size for saving", async () => {
    const user = userEvent.setup();
    render(<ControlledStylePanel />);

    // Core look controls remain visible at top level
    expect(screen.getByText("Code colour")).toBeInTheDocument();
    expect(screen.getByText("Paper colour")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Swap colours/i })).toBeInTheDocument();
    expect(screen.getByText("Quick colours")).toBeInTheDocument();
    expect(screen.getByText("Dot shape")).toBeInTheDocument();
    expect(screen.getByText("Corner squares")).toBeInTheDocument();
    expect(screen.getByText("Your picture in the code")).toBeInTheDocument();

    // Export size selector moved to PreviewPanel
    expect(screen.queryByText("Picture size for saving")).not.toBeInTheDocument();

    // Advanced print settings collapsed with active summary
    const advTrigger = screen.getByRole("button", { name: /Advanced print settings/i });
    expect(advTrigger).toHaveAttribute("aria-expanded", "false");
    expect(advTrigger).toHaveTextContent("Level Q · 4 squares");
    expect(screen.queryByText("Safety level")).not.toBeInTheDocument();
    expect(screen.queryByText("Blank border")).not.toBeInTheDocument();

    // Expanding reveals Safety level and Blank border
    await user.click(advTrigger);
    expect(advTrigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Safety level")).toBeInTheDocument();
    expect(screen.getByText("Blank border")).toBeInTheDocument();
  });

  it("displays a warning badge on collapsed Advanced print settings when margin < 4", () => {
    render(<ControlledStylePanel initial={{ ...DEFAULT_STYLE, margin: 2 }} />);

    const advTrigger = screen.getByRole("button", { name: /Advanced print settings/i });
    expect(advTrigger).toHaveAttribute("aria-expanded", "false");
    expect(advTrigger).toHaveTextContent("Level Q · 2 squares");
    expect(advTrigger).toHaveTextContent(/Check/i);
  });

  it("displays a warning badge on collapsed Advanced print settings when inlay mode uses ec !== H", () => {
    render(
      <ControlledStylePanel
        initial={{ ...DEFAULT_STYLE, logo: SAMPLE_LOGO_URL, logoMode: "inlay", ec: "Q" }}
      />,
    );

    const advTrigger = screen.getByRole("button", { name: /Advanced print settings/i });
    expect(advTrigger).toHaveAttribute("aria-expanded", "false");
    expect(advTrigger).toHaveTextContent(/Check/i);
    // Inlay warning message stays visible outside the collapsed drawer
    expect(screen.getByText(/"Into the code" needs the Safety level set to H/i)).toBeInTheDocument();
  });

  it("keeps Fine-tune picture collapsed when a picture is loaded and restores tone without removing picture", async () => {
    const user = userEvent.setup();
    let latest: StyleState = {
      ...DEFAULT_STYLE,
      logo: SAMPLE_LOGO_URL,
      logoScale: 0.5,
      logoThreshold: 0.75,
      logoBrightness: 2.0,
      logoContrast: 1.8,
      logoFade: 0.5,
      logoEdge: "crisp",
    };

    render(
      <ControlledStylePanel
        initial={latest}
        onStateChange={(s) => {
          latest = s;
        }}
      />,
    );

    // Visible picture controls
    expect(screen.getByText("Mix style")).toBeInTheDocument();
    expect(screen.getByText("How big")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "25%" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "full" })).toBeInTheDocument();
    expect(screen.getByText(/Safe at any size/i)).toBeInTheDocument();

    // Fine-tune picture collapsed by default
    const fineTuneTrigger = screen.getByRole("button", { name: /Fine-tune picture/i });
    expect(fineTuneTrigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("How dark")).not.toBeInTheDocument();
    expect(screen.queryByText("Brightness")).not.toBeInTheDocument();
    expect(screen.queryByText("Pop")).not.toBeInTheDocument();
    expect(screen.queryByText("Fade")).not.toBeInTheDocument();
    expect(screen.queryByText("Picture style")).not.toBeInTheDocument();

    // Expand Fine-tune picture
    await user.click(fineTuneTrigger);
    expect(fineTuneTrigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("How dark")).toBeInTheDocument();
    expect(screen.getByText("Brightness")).toBeInTheDocument();
    expect(screen.getByText("Pop")).toBeInTheDocument();
    expect(screen.getByText("Fade")).toBeInTheDocument();
    expect(screen.getByText("Picture style")).toBeInTheDocument();

    // Click Reset tone — restores tone defaults while keeping the picture & scale
    await user.click(screen.getByRole("button", { name: /Reset tone/i }));
    expect(latest.logo).toBe(SAMPLE_LOGO_URL);
    expect(latest.logoScale).toBe(0.5);
    expect(latest.logoThreshold).toBe(DEFAULT_STYLE.logoThreshold);
    expect(latest.logoBrightness).toBe(DEFAULT_STYLE.logoBrightness);
    expect(latest.logoContrast).toBe(DEFAULT_STYLE.logoContrast);
    expect(latest.logoFade).toBe(DEFAULT_STYLE.logoFade);
    expect(latest.logoEdge).toBe(DEFAULT_STYLE.logoEdge);
  });

  it("calls onResetStyle when Reset style is clicked", async () => {
    const user = userEvent.setup();
    const onResetStyle = vi.fn();
    render(<ControlledStylePanel onResetStyle={onResetStyle} />);

    await user.click(screen.getByRole("button", { name: /Reset style/i }));
    expect(onResetStyle).toHaveBeenCalledTimes(1);
  });
});
