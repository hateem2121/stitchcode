import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  Decode,
  Pill,
  Seg,
  SelectField,
  SliderRow,
  Tip,
  ToastProvider,
} from "./ui";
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

  it("Decode exposes static sr-only text without aria-label on outer span", () => {
    const { container } = render(
      <h2>
        <Decode text="Pick, style, print." />
      </h2>,
    );

    const heading = screen.getByRole("heading", {
      level: 2,
      name: "Pick, style, print.",
    });
    expect(heading).toBeInTheDocument();

    const outerSpan = container.querySelector("h2 > span");
    expect(outerSpan).not.toBeNull();
    expect(outerSpan).not.toHaveAttribute("aria-label");

    const srSpan = outerSpan?.querySelector(".sr-only");
    expect(srSpan).toHaveTextContent("Pick, style, print.");

    const hiddenSpan = outerSpan?.querySelector('[aria-hidden="true"]');
    expect(hiddenSpan).not.toBeNull();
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
    expect(defaultBtn.querySelector("svg")).toHaveAttribute(
      "aria-hidden",
      "true",
    );

    const customBtn = screen.getByRole("button", {
      name: "More information about Corner squares",
    });
    expect(customBtn).toHaveAttribute("type", "button");

    await user.tab();
    expect(defaultBtn).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(
      await screen.findByRole("region", { name: "Help information" }),
    ).toHaveTextContent("Default tooltip copy");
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

    expect(
      screen.getByRole("radiogroup", { name: "Dot shape" }),
    ).toHaveAttribute("aria-label", "Dot shape");
    expect(
      screen.getByRole("radiogroup", { name: "Corner style" }),
    ).toHaveAttribute("aria-labelledby", "seg-heading");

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
        <ContentForms
          type="url"
          setType={vi.fn()}
          forms={DEFAULT_FORMS}
          patch={vi.fn()}
        />
      </ToastProvider>,
    );

    expect(
      screen.getByRole("button", {
        name: "More information about Blank border",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: "More information about Safety level",
      }),
    ).toBeInTheDocument();
    // ContentForms URL form has a TextInput with a tip (e.g. Link / Web address)
    const tipButtons = screen.getAllByRole("button", {
      name: /^More information about /,
    });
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

    expect(
      screen.getByRole("radiogroup", { name: "Dot shape" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("radiogroup", { name: "Corner squares" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("radiogroup", { name: "Mix style" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("radiogroup", { name: "Picture style" }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: "More information about Corner squares",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: "More information about Your picture in the code",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "More information about Mix style" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: "More information about Picture style",
      }),
    ).toBeInTheDocument();
  });

  it("PreviewPanel export buttons expose explicit aria-label and decorative icons", () => {
    const originalShare = navigator.share;
    Object.defineProperty(navigator, "share", {
      value: vi.fn(),
      configurable: true,
    });

    try {
      const matrix = createMatrix(
        "https://RUN-APPAREL.github.io/stitchcode",
        "M",
      );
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

      const copyBtn = screen.getByRole("button", {
        name: "Copy QR code to clipboard",
      });
      expect(copyBtn).toHaveAttribute(
        "aria-label",
        "Copy QR code to clipboard",
      );
      expect(copyBtn.querySelector("svg")).toHaveAttribute(
        "aria-hidden",
        "true",
      );

      const shareBtn = screen.getByRole("button", { name: "Share QR code" });
      expect(shareBtn).toHaveAttribute("aria-label", "Share QR code");
      expect(shareBtn.querySelector("svg")).toHaveAttribute(
        "aria-hidden",
        "true",
      );

      const printBtn = screen.getByRole("button", { name: "Print QR code" });
      expect(printBtn).toHaveAttribute("aria-label", "Print QR code");
      expect(printBtn.querySelector("svg")).toHaveAttribute(
        "aria-hidden",
        "true",
      );
    } finally {
      Object.defineProperty(navigator, "share", {
        value: originalShare,
        configurable: true,
      });
    }
  });

  it("Anatomy disclosure buttons expose aria-expanded and aria-controls linked to panel id", () => {
    render(<Anatomy />);

    const finderBtn = screen.getByRole("button", {
      name: /1\s*Corner squares/i,
    });
    const timingBtn = screen.getByRole("button", {
      name: /2\s*Counting line/i,
    });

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

    const alpineTheme = screen.getByRole("button", {
      name: "Switch to Comelea Alpine theme",
    });
    const tealTheme = screen.getByRole("button", {
      name: "Switch to Teal Wave & Lagoon theme",
    });
    expect(alpineTheme).toHaveAttribute("type", "button");
    expect(alpineTheme).toHaveAttribute("aria-pressed", "true");
    expect(tealTheme).toHaveAttribute("type", "button");
    expect(tealTheme).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(tealTheme);
    expect(tealTheme).toHaveAttribute("aria-pressed", "true");
    expect(alpineTheme).toHaveAttribute("aria-pressed", "false");

    const restoreBtn = await screen.findByRole(
      "button",
      { name: "Restore this build" },
      { timeout: 8000 },
    );
    expect(restoreBtn).toHaveAttribute("type", "button");
    expect(restoreBtn).toHaveAttribute("aria-label", "Restore this build");
  }, 15_000);
});
