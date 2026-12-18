import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Stat } from "../App";
import { Seg, ToastProvider, useToast } from "./ui";
import { Anatomy, FAQ } from "./Sections";

const originalMatchMedia = window.matchMedia;

afterEach(() => {
  window.matchMedia = originalMatchMedia;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Stat counter (requestAnimationFrame)", () => {
  it("counts up with ease-out after delay and cancels on unmount", () => {
    let now = 1000;
    let nextId = 1;
    const callbacks = new Map<number, FrameRequestCallback>();

    vi.spyOn(performance, "now").mockImplementation(() => now);
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      const id = nextId++;
      callbacks.set(id, cb);
      return id;
    });
    const cancelSpy = vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
      callbacks.delete(id);
    });

    const flushFrame = (time: number) => {
      now = time;
      const entries = Array.from(callbacks.entries());
      callbacks.clear();
      for (const [, cb] of entries) {
        cb(time);
      }
    };

    const { unmount } = render(<Stat n={10} label="tests" delay={0.5} />);
    expect(screen.getByText("0")).toBeInTheDocument();
    expect(rafSpy).toHaveBeenCalled();

    // Still before delay (1000 + 500 = 1500)
    act(() => flushFrame(1300));
    expect(screen.getByText("0")).toBeInTheDocument();

    // Halfway through 800ms duration (1500 + 400 = 1900): ease-out 1 - 0.5^3 = 0.875 -> round(8.75) = 9
    act(() => flushFrame(1900));
    expect(screen.getByText("9")).toBeInTheDocument();

    // Unmount mid-animation cancels the pending frame
    unmount();
    expect(cancelSpy).toHaveBeenCalled();
  });

  it("renders the final value immediately when prefers-reduced-motion is enabled", () => {
    window.matchMedia = ((query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)",
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;

    const rafSpy = vi.spyOn(window, "requestAnimationFrame");
    render(<Stat n={7} label="ways to share" delay={0.5} />);
    expect(screen.getByText("7")).toBeInTheDocument();
    expect(rafSpy).not.toHaveBeenCalled();
  });
});

describe("Seg sliding pill and keyboard navigation", () => {
  const options = [
    { value: "a", label: "Alpha" },
    { value: "b", label: "Beta" },
    { value: "c", label: "Gamma" },
  ] as const;

  function SegHarness() {
    const [val, setVal] = useState<"a" | "b" | "c">("a");
    return <Seg options={[...options]} value={val} onChange={setVal} aria-label="Test options" />;
  }

  it("updates sliding pill position, aria-checked, and roving focus on click and arrow keys", () => {
    const { container } = render(<SegHarness />);
    const group = screen.getByRole("radiogroup");
    const radios = screen.getAllByRole("radio");
    const pill = container.querySelector(".seg-pill") as HTMLSpanElement;

    expect(pill).toBeInTheDocument();
    expect(pill.style.transform).toBe("translateX(0%)");
    expect(radios[0]).toHaveAttribute("aria-checked", "true");
    expect(radios[0]).toHaveAttribute("tabindex", "0");
    expect(radios[1]).toHaveAttribute("tabindex", "-1");

    // Click second option
    fireEvent.click(radios[1]);
    expect(radios[1]).toHaveAttribute("aria-checked", "true");
    expect(pill.style.transform).toBe("translateX(100%)");

    // ArrowRight moves to third option and focuses it
    fireEvent.keyDown(group, { key: "ArrowRight" });
    expect(radios[2]).toHaveAttribute("aria-checked", "true");
    expect(radios[2]).toHaveFocus();
    expect(pill.style.transform).toBe("translateX(200%)");

    // Home returns to first option
    fireEvent.keyDown(group, { key: "Home" });
    expect(radios[0]).toHaveAttribute("aria-checked", "true");
    expect(radios[0]).toHaveFocus();
    expect(pill.style.transform).toBe("translateX(0%)");
  });
});

describe("ToastProvider CSS enter/exit lifecycle", () => {
  function ToastTrigger() {
    const toast = useToast();
    return (
      <button type="button" onClick={() => toast("success", "Saved build")}>
        Notify
      </button>
    );
  }

  it("enters, transitions to exit state, and unmounts after dismissal", () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <ToastTrigger />
      </ToastProvider>,
    );

    const liveRegion = screen.getByRole("status");
    expect(liveRegion).toHaveAttribute("aria-live", "polite");

    fireEvent.click(screen.getByRole("button", { name: "Notify" }));
    const toastText = screen.getByText("Saved build");
    const toastEl = toastText.closest("[data-state]") as HTMLElement;
    expect(toastEl).toHaveAttribute("data-state", "open");
    expect(toastEl).toHaveClass("toast-enter");

    // After 3200ms, toast enters leaving state
    act(() => {
      vi.advanceTimersByTime(3200);
    });
    expect(toastEl).toHaveAttribute("data-state", "leaving");
    expect(toastEl).toHaveClass("toast-exit");

    // After 200ms exit animation, toast is removed
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(screen.queryByText("Saved build")).not.toBeInTheDocument();
  });
});

describe("FAQ CSS accordion and icon rotation", () => {
  it("toggles aria-expanded, icon rotation, and grid-row collapse classes", () => {
    render(<FAQ />);
    const buttons = screen.getAllByRole("button");
    expect(buttons[0]).toHaveAttribute("aria-expanded", "true");
    expect(buttons[1]).toHaveAttribute("aria-expanded", "false");

    const panel0 = document.getElementById("faq-panel-0")!;
    const panel1 = document.getElementById("faq-panel-1")!;
    expect(panel0).toHaveClass("collapse-grid", "is-open");
    expect(panel0).toHaveAttribute("aria-hidden", "false");
    expect(panel1).toHaveClass("collapse-grid");
    expect(panel1).not.toHaveClass("is-open");
    expect(panel1).toHaveAttribute("aria-hidden", "true");

    const icon0 = buttons[0].querySelector(".faq-icon")!;
    const icon1 = buttons[1].querySelector(".faq-icon")!;
    expect(icon0).toHaveClass("rotate-45");
    expect(icon1).toHaveClass("rotate-0");

    // Click second FAQ item
    fireEvent.click(buttons[1]);
    expect(buttons[0]).toHaveAttribute("aria-expanded", "false");
    expect(buttons[1]).toHaveAttribute("aria-expanded", "true");
    expect(panel0).not.toHaveClass("is-open");
    expect(panel1).toHaveClass("is-open");
    expect(icon0).toHaveClass("rotate-0");
    expect(icon1).toHaveClass("rotate-45");
  });
});

describe("Anatomy CSS highlight overlays and collapse panels", () => {
  it("switches between region and ring highlight overlays and expands the active panel", () => {
    const { container } = render(<Anatomy />);

    // Default active part is "finder" (region highlight)
    expect(container.querySelector(".anatomy-region-in")).toBeInTheDocument();
    expect(container.querySelector(".anatomy-ring-in")).not.toBeInTheDocument();

    const quietHotspot = screen.getByRole("button", { name: "Clear border" });
    expect(quietHotspot).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(quietHotspot);
    expect(quietHotspot).toHaveAttribute("aria-pressed", "true");
    expect(container.querySelector(".anatomy-ring-in")).toBeInTheDocument();
    expect(container.querySelector(".anatomy-region-in")).not.toBeInTheDocument();

    // Only one Anatomy collapse panel is open
    const openPanels = container.querySelectorAll(".collapse-grid.is-open");
    expect(openPanels).toHaveLength(1);
    expect(openPanels[0].textContent).toContain("empty space around the code");
  });
});

describe("Motion runtime removal regression checks", () => {
  const root = resolve(process.cwd());

  it("has no motion dependency in package.json or vendor-motion chunk in vite.config.js", () => {
    const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
    expect(pkg.dependencies?.motion).toBeUndefined();
    expect(pkg.devDependencies?.motion).toBeUndefined();

    const viteConfig = readFileSync(resolve(root, "vite.config.js"), "utf8");
    expect(viteConfig).not.toContain("vendor-motion");
  });

  it("emits no vendor-motion chunk or modulepreload in dist when built", () => {
    const distHtmlPath = resolve(root, "dist/index.html");
    const distAssetsPath = resolve(root, "dist/assets");
    if (!existsSync(distHtmlPath) || !existsSync(distAssetsPath)) {
      return;
    }
    const html = readFileSync(distHtmlPath, "utf8");
    expect(html).not.toContain("vendor-motion");

    const assets = readdirSync(distAssetsPath);
    expect(assets.some((f) => f.includes("vendor-motion"))).toBe(false);
  });
});
