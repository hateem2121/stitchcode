import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Decode, Pill, Reveal, Seg, SelectField, SliderRow, Tip, ToastProvider } from "./ui";
import { StylePanel } from "./StylePanel";
import { PreviewPanel } from "./PreviewPanel";
import { Anatomy } from "./Sections";
import { ContentForms } from "./ContentForms";
import App from "../App";
import { DEFAULT_STYLE, type StyleState } from "../lib/style";
import { DEFAULT_FORMS } from "../lib/payloads";
import { createMatrix } from "../lib/qr";
import { openVault, vaultSet } from "../lib/crypto";

describe("Shared UI primitives accessibility", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("Decode renders clean single-node heading text without dual sr-only/aria-hidden spans", () => {
    const { container } = render(
      <h2>
        <Decode text="Pick, style, print." />
      </h2>,
    );

    const heading = screen.getByRole("heading", { level: 2, name: "Pick, style, print." });
    expect(heading).toBeInTheDocument();
    expect(heading.textContent).toBe("Pick, style, print.");

    const outerSpan = container.querySelector("h2 > span");
    expect(outerSpan).not.toBeNull();
    expect(outerSpan).not.toHaveAttribute("aria-label");
    expect(outerSpan?.querySelector(".sr-only")).toBeNull();
    expect(outerSpan?.querySelector('[aria-hidden="true"]')).toBeNull();
    expect(outerSpan?.childNodes).toHaveLength(1);
    expect(outerSpan?.firstChild?.nodeType).toBe(Node.TEXT_NODE);
  });

  it("Reveal keeps above-the-fold content visible and progressively reveals below-the-fold elements", () => {
    const { container: aboveContainer } = render(
      <Reveal>
        <p>Above fold</p>
      </Reveal>,
    );
    const aboveEl = aboveContainer.firstElementChild as HTMLElement;
    expect(aboveEl).not.toHaveClass("reveal-pending");

    let ioCallback: IntersectionObserverCallback | null = null;
    const originalIO = window.IntersectionObserver;
    const rectSpy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue({
        top: 1600,
        bottom: 1800,
        left: 0,
        right: 300,
        width: 300,
        height: 200,
        x: 0,
        y: 1600,
        toJSON: () => ({}),
      });
    window.IntersectionObserver = class MockIntersectionObserver {
      constructor(cb: IntersectionObserverCallback) {
        ioCallback = cb;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    } as unknown as typeof IntersectionObserver;

    try {
      const { container: belowContainer } = render(
        <Reveal>
          <p>Below fold</p>
        </Reveal>,
      );
      const belowEl = belowContainer.firstElementChild as HTMLElement;
      expect(belowEl).toHaveClass("reveal-pending");

      act(() => {
        ioCallback?.(
          [{ isIntersecting: true } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        );
      });

      expect(belowEl).not.toHaveClass("reveal-pending");
      expect(belowEl).toHaveClass("is-in");

      // Fallback timer ensures visibility if IntersectionObserver never fires
      vi.useFakeTimers();
      try {
        const { container: slowContainer } = render(
          <Reveal stagger>
            <p>Slow IO item</p>
          </Reveal>,
        );
        const slowEl = slowContainer.firstElementChild as HTMLElement;
        expect(slowEl).toHaveClass("reveal-pending");

        act(() => {
          vi.advanceTimersByTime(1500);
        });

        expect(slowEl).not.toHaveClass("reveal-pending");
      } finally {
        vi.useRealTimers();
      }

      // Missing IntersectionObserver keeps content immediately visible
      window.IntersectionObserver = undefined as unknown as typeof IntersectionObserver;
      const { container: noIoContainer } = render(
        <Reveal>
          <p>No IO fallback</p>
        </Reveal>,
      );
      expect(noIoContainer.firstElementChild).not.toHaveClass("reveal-pending");
    } finally {
      rectSpy.mockRestore();
      window.IntersectionObserver = originalIO;
    }
  });

  it("Tip renders a native button with default and custom aria-label and opens on activation", async () => {
    const user = userEvent.setup();
    render(
      <div>
        <Tip text="Default tooltip copy" />
        <Tip text="Corner explanation" label="Corner squares" />
      </div>,
    );

    const defaultBtn = screen.getByRole("button", { name: "More information" });
    expect(defaultBtn.tagName).toBe("BUTTON");
    expect(defaultBtn).toHaveAttribute("type", "button");
    expect(defaultBtn.querySelector("svg")).toHaveAttribute("aria-hidden", "true");

    const customBtn = screen.getByRole("button", {
      name: "More information about Corner squares",
    });
    expect(customBtn).toHaveAttribute("type", "button");

    await user.tab();
    expect(defaultBtn).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("region", { name: "Help information" })).toHaveTextContent(
      "Default tooltip copy",
    );
  });

  it("child-wrapping Tip opens on hover and focus, links via aria-describedby, and dismisses on Escape", async () => {
    const user = userEvent.setup();
    render(
      <Tip text="Comelea Alpine · Warm paper">
        <button type="button" aria-label="Switch to Comelea Alpine theme">
          Alpine
        </button>
      </Tip>,
    );

    const trigger = screen.getByRole("button", { name: "Switch to Comelea Alpine theme" });
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    expect(trigger).not.toHaveAttribute("aria-describedby");

    // Hover opens tooltip and sets aria-describedby
    await user.hover(trigger);
    const hoverTooltip = screen.getByRole("tooltip");
    expect(hoverTooltip).toHaveTextContent("Comelea Alpine · Warm paper");
    expect(trigger).toHaveAttribute("aria-describedby", hoverTooltip.id);

    // Escape dismisses tooltip and clears aria-describedby
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    expect(trigger).not.toHaveAttribute("aria-describedby");

    // Keyboard focus opens tooltip and Escape dismisses while keeping focus on trigger
    await user.tab();
    expect(trigger).toHaveFocus();
    const focusTooltip = screen.getByRole("tooltip");
    expect(focusTooltip).toHaveTextContent("Comelea Alpine · Warm paper");
    expect(trigger).toHaveAttribute("aria-describedby", focusTooltip.id);

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(trigger).not.toHaveAttribute("aria-describedby");
  });

  it("SelectField supports mouse and keyboard selection with ARIA combobox/listbox semantics", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const options = [
      { value: "L" as const, label: "Level L — Compact" },
      { value: "M" as const, label: "Level M — Balanced" },
      { value: "Q" as const, label: "Level Q — Tough" },
      { value: "H" as const, label: "Level H — Max" },
    ];

    render(
      <SelectField
        label="Safety level"
        value="M"
        onChange={onChange}
        options={options}
      />,
    );

    const trigger = screen.getByRole("combobox", { name: "Safety level" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveAttribute("aria-haspopup", "listbox");
    expect(trigger).toHaveTextContent("Level M — Balanced");

    // Mouse open & select
    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    const listbox = screen.getByRole("listbox", { name: "Safety level" });
    expect(trigger).toHaveAttribute("aria-controls", listbox.id);
    expect(screen.getByRole("option", { name: "Level M — Balanced" })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    await user.click(screen.getByRole("option", { name: "Level H — Max" }));
    expect(onChange).toHaveBeenCalledWith("H");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveFocus();

    // Keyboard open, navigate with ArrowDown / Home / End / ArrowUp, and select with Enter
    onChange.mockClear();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("listbox")).toBeInTheDocument();

    // Active starts at selectedIndex (1 = M); End jumps to H (3), Home jumps to L (0), ArrowDown -> M (1), ArrowDown -> Q (2)
    await user.keyboard("{End}");
    const optH = screen.getByRole("option", { name: "Level H — Max" });
    expect(trigger).toHaveAttribute("aria-activedescendant", optH.id);

    await user.keyboard("{Home}");
    const optL = screen.getByRole("option", { name: "Level L — Compact" });
    expect(trigger).toHaveAttribute("aria-activedescendant", optL.id);

    await user.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    expect(onChange).toHaveBeenCalledWith("Q");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();

    // Escape closes without calling onChange
    onChange.mockClear();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    await user.keyboard("{ArrowUp}{Escape}");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
    expect(trigger).toHaveFocus();
  });

  it("Seg applies aria-label or aria-labelledby on radiogroup and rejects unlabeled usage at compile time", () => {
    const onChange = vi.fn();
    render(
      <div>
        <Seg
          aria-label="Dot shape"
          value="square"
          onChange={onChange}
          options={[
            { value: "square", label: "Square" },
            { value: "dots", label: "Dots" },
          ]}
        />
        <span id="seg-heading">Corner style</span>
        <Seg
          aria-labelledby="seg-heading"
          value="square"
          onChange={onChange}
          options={[
            { value: "square", label: "Square" },
            { value: "rounded", label: "Rounded" },
          ]}
        />
      </div>,
    );

    expect(screen.getByRole("radiogroup", { name: "Dot shape" })).toHaveAttribute(
      "aria-label",
      "Dot shape",
    );
    expect(screen.getByRole("radiogroup", { name: "Corner style" })).toHaveAttribute(
      "aria-labelledby",
      "seg-heading",
    );

    // Compile-time check: omitting both aria-label and aria-labelledby must fail TypeScript typecheck.
    const _invalidSeg = () => (
      // @ts-expect-error Seg requires either aria-label or aria-labelledby
      <Seg
        value="square"
        onChange={onChange}
        options={[{ value: "square", label: "Square" }]}
      />
    );
    expect(typeof _invalidSeg).toBe("function");
  });

  it("Pill forwards aria-label and aria-pressed", () => {
    render(
      <Pill aria-label="Toggle favorite" aria-pressed={true}>
        Star
      </Pill>,
    );

    const btn = screen.getByRole("button", { name: "Toggle favorite" });
    expect(btn).toHaveAttribute("type", "button");
    expect(btn).toHaveAttribute("aria-pressed", "true");
  });

  it("SliderRow, SelectField, and ContentForms TextInput provide contextual Tip button labels", () => {
    render(
      <ToastProvider>
        <SliderRow
          label="Blank border"
          tip="Border tip"
          value={4}
          min={0}
          max={10}
          onChange={vi.fn()}
        />
        <SelectField
          label="Safety level"
          tip="Safety tip"
          value="M"
          onChange={vi.fn()}
          options={[{ value: "M", label: "Level M" }]}
        />
        <ContentForms type="url" setType={vi.fn()} forms={DEFAULT_FORMS} patch={vi.fn()} />
      </ToastProvider>,
    );

    expect(
      screen.getByRole("button", { name: "More information about Blank border" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "More information about Safety level" }),
    ).toBeInTheDocument();
    // ContentForms URL form has a TextInput with a tip (e.g. Link / Web address)
    const tipButtons = screen.getAllByRole("button", { name: /^More information about / });
    expect(tipButtons.length).toBeGreaterThanOrEqual(2);
  });

  it("StylePanel exposes aria-pressed on quick colours, named Seg radiogroups, and contextual Tip labels", () => {
    const styleWithLogo: StyleState = {
      ...DEFAULT_STYLE,
      logo: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    };
    render(
      <ToastProvider>
        <StylePanel style={styleWithLogo} setStyle={vi.fn()} mergePct={10} />
      </ToastProvider>,
    );

    const classicBlack = screen.getByRole("button", { name: "Classic black" });
    const hotRed = screen.getByRole("button", { name: "Hot red" });
    expect(classicBlack).toHaveAttribute("type", "button");
    expect(classicBlack).toHaveAttribute("aria-pressed", "true");
    expect(hotRed).toHaveAttribute("type", "button");
    expect(hotRed).toHaveAttribute("aria-pressed", "false");

    expect(screen.getByRole("radiogroup", { name: "Dot shape" })).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: "Corner squares" })).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: "Mix style" })).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: "Picture style" })).toBeInTheDocument();

    expect(
      screen.getByRole("button", { name: "More information about Corner squares" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "More information about Your picture in the code" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "More information about Mix style" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "More information about Picture style" }),
    ).toBeInTheDocument();
  });

  it("PreviewPanel export buttons expose explicit aria-label and decorative icons", () => {
    const originalShare = navigator.share;
    Object.defineProperty(navigator, "share", {
      value: vi.fn(),
      configurable: true,
    });

    try {
      const matrix = createMatrix("https://RUN-APPAREL.github.io/stitchcode", "M");
      render(
        <ToastProvider>
          <PreviewPanel
            payload="https://RUN-APPAREL.github.io/stitchcode"
            matrix={matrix}
            style={DEFAULT_STYLE}
            filenameBase="stitchcode-test"
            logoGrid={null}
            logoN={0}
            onAutoFix={vi.fn()}
          />
        </ToastProvider>,
      );

      const copyBtn = screen.getByRole("button", { name: "Copy QR code to clipboard" });
      expect(copyBtn).toHaveAttribute("aria-label", "Copy QR code to clipboard");
      expect(copyBtn.querySelector("svg")).toHaveAttribute("aria-hidden", "true");

      const shareBtn = screen.getByRole("button", { name: "Share QR code" });
      expect(shareBtn).toHaveAttribute("aria-label", "Share QR code");
      expect(shareBtn.querySelector("svg")).toHaveAttribute("aria-hidden", "true");

      const printBtn = screen.getByRole("button", { name: "Print QR code" });
      expect(printBtn).toHaveAttribute("aria-label", "Print QR code");
      expect(printBtn.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    } finally {
      Object.defineProperty(navigator, "share", {
        value: originalShare,
        configurable: true,
      });
    }
  });

  it("Anatomy disclosure buttons expose aria-expanded and aria-controls linked to panel id", () => {
    render(<Anatomy />);

    const finderBtn = screen.getByRole("button", { name: /1\s*Corner squares/i });
    const timingBtn = screen.getByRole("button", { name: /2\s*Counting line/i });

    expect(finderBtn).toHaveAttribute("aria-expanded", "true");
    expect(timingBtn).toHaveAttribute("aria-expanded", "false");

    const finderControls = finderBtn.getAttribute("aria-controls");
    expect(finderControls).toBeTruthy();
    expect(document.getElementById(finderControls!)).not.toBeNull();

    fireEvent.click(timingBtn);
    expect(timingBtn).toHaveAttribute("aria-expanded", "true");
    expect(finderBtn).toHaveAttribute("aria-expanded", "false");

    const timingControls = timingBtn.getAttribute("aria-controls");
    expect(timingControls).toBeTruthy();
    expect(document.getElementById(timingControls!)).not.toBeNull();
  });

  it("App Header theme buttons expose aria-pressed and History restore button exposes aria-label", async () => {
    const status = await openVault();
    expect(status).toBe("ready");
    await vaultSet("history", [
      {
        id: "hist-1",
        ts: Date.now(),
        type: "url",
        forms: DEFAULT_FORMS,
        style: DEFAULT_STYLE,
        payload: "https://example.com",
      },
    ]);

    render(<App />);
    await act(async () => {});

    const alpineTheme = screen.getByRole("button", { name: "Switch to Comelea Alpine theme" });
    const tealTheme = screen.getByRole("button", { name: "Switch to Teal Wave & Lagoon theme" });
    expect(alpineTheme).toHaveAttribute("type", "button");
    expect(alpineTheme).toHaveAttribute("aria-pressed", "true");
    expect(tealTheme).toHaveAttribute("type", "button");
    expect(tealTheme).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(tealTheme);
    expect(tealTheme).toHaveAttribute("aria-pressed", "true");
    expect(alpineTheme).toHaveAttribute("aria-pressed", "false");

    const restoreBtn = await screen.findByRole(
      "button",
      { name: /^Restore .+ \(URL\)$/ },
      { timeout: 8000 },
    );
    expect(restoreBtn).toHaveAttribute("type", "button");
    expect(restoreBtn.getAttribute("aria-label")).toMatch(/^Restore .+ \(URL\)$/);
  }, 15_000);
});
