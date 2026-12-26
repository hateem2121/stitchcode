import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ClampedNumberInput, ColorField, Pill, Seg, TextArea, TextInput, Tip, ToastProvider, useToast } from "./ui";

describe("ColorField focus-visible accessibility", () => {
  it("exposes focus-visible outlines on swatch label, pill container, and hex input", () => {
    const onChange = vi.fn();
    render(<ColorField label="Code colour" value="#1c1c1a" onChange={onChange} />);

    const colorInput = screen.getByLabelText("Code colour colour picker");
    const swatchLabel = colorInput.closest("label");
    const pillContainer = swatchLabel?.parentElement;
    const hexInput = screen.getByLabelText("Code colour hex value");

    expect(swatchLabel).not.toBeNull();
    expect(swatchLabel?.className).toContain("has-focus-visible:outline-2");
    expect(swatchLabel?.className).toContain("has-focus-visible:outline-accent2");
    expect(swatchLabel?.className).toContain("has-focus-visible:outline-offset-2");

    expect(pillContainer).not.toBeNull();
    expect(pillContainer?.className).toContain("has-focus-visible:outline-2");
    expect(pillContainer?.className).toContain("has-focus-visible:outline-accent2");
    expect(pillContainer?.className).toContain("has-focus-visible:outline-offset-2");

    expect(hexInput.className).not.toContain("outline-none");
  });

  it("normalizes 3-char and trimmed hex inputs, formats native picker value, and skips onChange for invalid input", () => {
    const onChange = vi.fn();
    const { rerender } = render(<ColorField label="Code colour" value="#abc" onChange={onChange} />);

    const colorInput = screen.getByLabelText("Code colour colour picker") as HTMLInputElement;
    const hexInput = screen.getByLabelText("Code colour hex value") as HTMLInputElement;

    // 3-char value is expanded to #rrggbb for native color input
    expect(colorInput.value).toBe("#aabbcc");

    // Typing a trimmed 3-char hex emits normalized 6-char lowercase hex
    fireEvent.change(hexInput, { target: { value: "  #F0A  " } });
    expect(onChange).toHaveBeenCalledWith("#ff00aa");

    // Partial/invalid typing does not emit onChange
    onChange.mockClear();
    fireEvent.change(hexInput, { target: { value: "#12" } });
    fireEvent.change(hexInput, { target: { value: "not-hex" } });
    expect(onChange).not.toHaveBeenCalled();

    // Invalid prop value falls back to #000000 on native color input
    rerender(<ColorField label="Code colour" value="invalid" onChange={onChange} />);
    expect(colorInput.value).toBe("#000000");
  });

  it("disables both inputs, skips them during keyboard Tab navigation, ignores edits, and mirrors external updates when disabled", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(
      <div>
        <button type="button">Before</button>
        <ColorField label="Paper colour" value="#f0eedf" onChange={onChange} disabled />
        <button type="button">After</button>
      </div>,
    );

    const beforeBtn = screen.getByRole("button", { name: "Before" });
    const afterBtn = screen.getByRole("button", { name: "After" });
    const colorInput = screen.getByLabelText("Paper colour colour picker") as HTMLInputElement;
    const hexInput = screen.getByLabelText("Paper colour hex value") as HTMLInputElement;
    const swatchLabel = colorInput.closest("label");
    const outerWrapper = swatchLabel?.parentElement?.parentElement;

    expect(colorInput).toBeDisabled();
    expect(hexInput).toBeDisabled();
    expect(outerWrapper?.className).toContain("opacity-45");
    expect(swatchLabel?.className).toContain("cursor-not-allowed");
    expect(swatchLabel?.className).not.toContain("cursor-pointer");
    expect(colorInput.className).toContain("cursor-not-allowed");
    expect(colorInput.className).not.toContain("cursor-pointer");
    expect(hexInput.className).toContain("cursor-not-allowed");

    // Keyboard Tab skips both disabled inputs and moves directly from Before to After
    beforeBtn.focus();
    expect(document.activeElement).toBe(beforeBtn);
    await user.tab();
    expect(document.activeElement).toBe(afterBtn);

    // User edits are ignored while disabled
    await user.type(hexInput, "#123456");
    await user.click(colorInput);
    expect(onChange).not.toHaveBeenCalled();
    expect(hexInput.value).toBe("#f0eedf");

    // External value updates still sync the displayed hex text while disabled
    rerender(
      <div>
        <button type="button">Before</button>
        <ColorField label="Paper colour" value="#ffffff" onChange={onChange} disabled />
        <button type="button">After</button>
      </div>,
    );
    expect(hexInput.value).toBe("#ffffff");
    expect(colorInput.value).toBe("#ffffff");
  });
});

describe("Seg component", () => {
  const options = [
    { value: "square" as const, label: "Square" },
    { value: "rounded" as const, label: "Rounded" },
    { value: "dots" as const, label: "Dots" },
  ];

  it("renders active option with text-active-ink over the bg-active-bg pill and WAI-ARIA radio attributes", () => {
    const onChange = vi.fn();
    render(<Seg aria-label="Dot style" value="rounded" onChange={onChange} options={options} />);

    const group = screen.getByRole("radiogroup");
    expect(group).toBeInTheDocument();

    const square = screen.getByRole("radio", { name: "Square" });
    const rounded = screen.getByRole("radio", { name: "Rounded" });
    const dots = screen.getByRole("radio", { name: "Dots" });

    expect(rounded).toHaveAttribute("aria-checked", "true");
    expect(rounded).toHaveAttribute("tabindex", "0");
    expect(rounded.className).toContain("text-active-ink");
    expect(rounded.className).not.toContain("text-accent-ink");
    expect(rounded.querySelector(".bg-active-bg")).not.toBeNull();

    for (const inactive of [square, dots]) {
      expect(inactive).toHaveAttribute("aria-checked", "false");
      expect(inactive).toHaveAttribute("tabindex", "-1");
      expect(inactive.className).toContain("text-ink-dim");
      expect(inactive.querySelector(".bg-active-bg")).toBeNull();
    }
  });

  it("calls onChange when an option is clicked", () => {
    const onChange = vi.fn();
    render(<Seg aria-label="Dot style" value="square" onChange={onChange} options={options} />);

    fireEvent.click(screen.getByRole("radio", { name: "Dots" }));
    expect(onChange).toHaveBeenCalledWith("dots");
  });

  it("supports arrow-key, Home, and End navigation with roving focus", () => {
    const onChange = vi.fn();
    render(<Seg aria-label="Dot style" value="square" onChange={onChange} options={options} />);

    const group = screen.getByRole("radiogroup");
    const rounded = screen.getByRole("radio", { name: "Rounded" });
    const dots = screen.getByRole("radio", { name: "Dots" });

    fireEvent.keyDown(group, { key: "ArrowRight" });
    expect(onChange).toHaveBeenLastCalledWith("rounded");
    expect(document.activeElement).toBe(rounded);

    fireEvent.keyDown(group, { key: "ArrowLeft" });
    expect(onChange).toHaveBeenLastCalledWith("dots");
    expect(document.activeElement).toBe(dots);

    fireEvent.keyDown(group, { key: "End" });
    expect(onChange).toHaveBeenLastCalledWith("dots");

    fireEvent.keyDown(group, { key: "Home" });
    expect(onChange).toHaveBeenLastCalledWith("square");
  });
});

describe("Accessible UI primitives", () => {
  it("Tip renders a native focusable button and toggles via click, Enter, Space, Escape, close button, and outside click", async () => {
    const user = userEvent.setup();
    render(
      <div>
        <Tip label="Your link" text="Paste any web address people should open." />
        <button type="button">Outside target</button>
      </div>,
    );

    const trigger = screen.getByRole("button", { name: "More information about Your link" });
    expect(trigger.tagName).toBe("BUTTON");
    expect(trigger).toHaveAttribute("aria-expanded", "false");

    // Open by click
    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Paste any web address people should open.")).toBeInTheDocument();

    // Close by Escape
    await user.keyboard("{Escape}");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Paste any web address people should open.")).not.toBeInTheDocument();

    // Open by keyboard Enter
    trigger.focus();
    await user.keyboard("{Enter}");
    expect(trigger).toHaveAttribute("aria-expanded", "true");

    // Close by keyboard Space
    await user.keyboard(" ");
    expect(trigger).toHaveAttribute("aria-expanded", "false");

    // Open again and close via close button
    await user.click(trigger);
    await user.click(screen.getByRole("button", { name: "Close help" }));
    expect(trigger).toHaveAttribute("aria-expanded", "false");

    // Open again and close via outside click
    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    await user.click(screen.getByRole("button", { name: "Outside target" }));
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  it("Pill forwards aria-label", () => {
    render(<Pill aria-label="Copy QR code to clipboard">Icon</Pill>);
    expect(screen.getByRole("button", { name: "Copy QR code to clipboard" })).toBeInTheDocument();
  });

  it("Seg forwards aria-labelledby to its radiogroup", () => {
    const onChange = vi.fn();
    render(
      <div>
        <span id="dot-label">Dot shape</span>
        <Seg
          aria-labelledby="dot-label"
          value="square"
          onChange={onChange}
          options={[
            { value: "square", label: "Square" },
            { value: "dots", label: "Dots" },
          ]}
        />
      </div>,
    );
    expect(screen.getByRole("radiogroup", { name: "Dot shape" })).toBeInTheDocument();
  });
});

describe("ToastProvider", () => {
  it("renders toasts pushed via useToast inside the status region", async () => {
    const user = userEvent.setup();

    function ToastTrigger() {
      const toast = useToast();
      return (
        <button type="button" onClick={() => toast("success", "QR code copied")}>
          Show toast
        </button>
      );
    }

    render(
      <ToastProvider>
        <ToastTrigger />
      </ToastProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Show toast" }));

    const statusRegion = screen.getByRole("status");
    expect(within(statusRegion).getByText("QR code copied")).toBeInTheDocument();
  });

  it("provides a safe no-op default when useToast is called outside ToastProvider", () => {
    function StandaloneTrigger() {
      const toast = useToast();
      return (
        <button type="button" onClick={() => toast("info", "No-op toast")}>
          Trigger outside provider
        </button>
      );
    }

    render(<StandaloneTrigger />);
    expect(() =>
      fireEvent.click(screen.getByRole("button", { name: "Trigger outside provider" })),
    ).not.toThrow();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});

describe("ClampedNumberInput component", () => {
  it("commits in-range values live and clamps values above max immediately", () => {
    const onCommit = vi.fn();
    render(
      <ClampedNumberInput
        id="export-px"
        value={1024}
        min={128}
        max={4096}
        onCommit={onCommit}
        unit="px"
        ariaLabel="Picture size in pixels"
      />,
    );

    const input = screen.getByLabelText("Picture size in pixels") as HTMLInputElement;
    expect(input.id).toBe("export-px");
    expect(input.value).toBe("1024");
    expect(screen.getByText("px")).toBeInTheDocument();

    fireEvent.change(input, { target: { value: "2048" } });
    expect(onCommit).toHaveBeenLastCalledWith(2048);
    expect(input.value).toBe("2048");

    fireEvent.change(input, { target: { value: "9999" } });
    expect(onCommit).toHaveBeenLastCalledWith(4096);
  });

  it("defers lower-bound clamping while typing and commits min on blur and Enter", () => {
    const onCommit = vi.fn();
    render(
      <ClampedNumberInput
        value={50}
        min={20}
        max={300}
        onCommit={onCommit}
        unit="mm"
        ariaLabel="Custom print width in millimeters"
        size="sm"
        className="ml-auto"
      />,
    );

    const input = screen.getByLabelText("Custom print width in millimeters") as HTMLInputElement;
    expect(input.parentElement?.className).toContain("ml-auto");

    // Typing below min keeps draft editable without calling onCommit
    fireEvent.change(input, { target: { value: "5" } });
    expect(input.value).toBe("5");
    expect(onCommit).not.toHaveBeenCalled();

    // Blurring commits clamped min and updates draft
    fireEvent.blur(input);
    expect(onCommit).toHaveBeenLastCalledWith(20);
    expect(input.value).toBe("20");

    // Typing below min again and pressing Enter commits clamped min
    onCommit.mockClear();
    fireEvent.change(input, { target: { value: "10" } });
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onCommit).toHaveBeenLastCalledWith(20);
    expect(input.value).toBe("20");
  });

  it("restores the last committed value on blur or Enter when draft is empty or non-numeric", () => {
    const onCommit = vi.fn();
    render(
      <ClampedNumberInput
        value={1024}
        min={128}
        max={4096}
        onCommit={onCommit}
        unit="px"
        ariaLabel="Picture size in pixels"
      />,
    );

    const input = screen.getByLabelText("Picture size in pixels") as HTMLInputElement;

    fireEvent.change(input, { target: { value: "" } });
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.blur(input);
    expect(onCommit).toHaveBeenLastCalledWith(1024);
    expect(input.value).toBe("1024");

    onCommit.mockClear();
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onCommit).toHaveBeenLastCalledWith(1024);
    expect(input.value).toBe("1024");
  });

  it("syncs displayed draft immediately when external value prop changes", () => {
    const onCommit = vi.fn();
    const { rerender } = render(
      <ClampedNumberInput
        value={50}
        min={20}
        max={300}
        onCommit={onCommit}
        unit="mm"
        ariaLabel="Custom print width in millimeters"
      />,
    );

    const input = screen.getByLabelText("Custom print width in millimeters") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "12" } });
    expect(input.value).toBe("12");

    rerender(
      <ClampedNumberInput
        value={75}
        min={20}
        max={300}
        onCommit={onCommit}
        unit="mm"
        ariaLabel="Custom print width in millimeters"
      />,
    );
    expect(input.value).toBe("75");
  });
});

describe("TextInput component", () => {
  it("associates label, sets aria-required, forwards change/blur, and applies standard focus styling", () => {
    const onChange = vi.fn();
    const onBlur = vi.fn();
    render(
      <TextInput
        label="Brand website domain"
        required
        type="url"
        value="id.example.com"
        onChange={onChange}
        onBlur={onBlur}
        placeholder="id.example.com"
        helper="Your brand's resolver domain."
      />,
    );

    const input = screen.getByLabelText(/Brand website domain/i) as HTMLInputElement;
    expect(input).toHaveAttribute("type", "url");
    expect(input).toHaveAttribute("aria-required", "true");
    expect(input).not.toHaveAttribute("aria-invalid");
    expect(input).toHaveAttribute("placeholder", "id.example.com");
    expect(input.value).toBe("id.example.com");

    const helper = screen.getByText("Your brand's resolver domain.");
    expect(input).toHaveAttribute("aria-describedby", helper.id);

    expect(input.className).toContain("py-2");
    expect(input.className).toContain("text-[13px]");
    expect(input.className).toContain("placeholder:text-ink-muted");
    expect(input.className).not.toContain("placeholder:text-ink-muted/60");
    expect(input.className).toContain("focus:shadow-brutal");
    expect(input.className).not.toContain("outline-none");

    fireEvent.change(input, { target: { value: "qr.brand.com" } });
    expect(onChange).toHaveBeenCalledWith("qr.brand.com");

    fireEvent.blur(input);
    expect(onBlur).toHaveBeenCalledTimes(1);
  });

  it("wires aria-invalid, aria-describedby, role=alert, and errorAction when error is present", () => {
    const onChange = vi.fn();
    const onFix = vi.fn();
    const { rerender } = render(
      <TextInput
        label="Brand website domain"
        required
        value="https://brand.com?ref=qr"
        onChange={onChange}
        error="Remove the query string (?ref=qr) from your brand domain."
        errorAction={{ label: "Use https://brand.com", onClick: onFix }}
        helper="Hidden while error is shown."
      />,
    );

    const input = screen.getByLabelText(/Brand website domain/i);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Remove the query string (?ref=qr) from your brand domain.");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAttribute("aria-describedby", alert.id);
    expect(input.className).toContain("border-danger");
    expect(input.className).toContain("focus:ring-2");
    expect(screen.queryByText("Hidden while error is shown.")).not.toBeInTheDocument();

    const actionBtn = screen.getByRole("button", { name: "Use https://brand.com" });
    fireEvent.click(actionBtn);
    expect(onFix).toHaveBeenCalledTimes(1);

    // Without errorAction, only the alert message renders
    rerender(
      <TextInput
        label="Brand website domain"
        required
        value="notadomain"
        onChange={onChange}
        error="Enter a full domain name with a dot."
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a full domain name with a dot.");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();

    // When disabled, error state is suppressed
    rerender(
      <TextInput
        label="Brand website domain"
        value="notadomain"
        onChange={onChange}
        error="Enter a full domain name with a dot."
        disabled
      />,
    );
    expect(screen.getByLabelText(/Brand website domain/i)).toBeDisabled();
    expect(screen.getByLabelText(/Brand website domain/i)).not.toHaveAttribute("aria-invalid");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("TextArea component", () => {
  it("associates label, defaults rows to 4, supports custom rows, forwards change/blur, and preserves focus-visible outlines", () => {
    const onChange = vi.fn();
    const onBlur = vi.fn();
    const { rerender } = render(
      <TextArea
        label="Your message"
        required
        value="Hello world"
        onChange={onChange}
        onBlur={onBlur}
        placeholder="Type anything you want people to read…"
        helper="Encoded directly as plain text."
      />,
    );

    const textarea = screen.getByLabelText(/Your message/i) as HTMLTextAreaElement;
    expect(textarea.tagName).toBe("TEXTAREA");
    expect(textarea).toHaveAttribute("rows", "4");
    expect(textarea).toHaveAttribute("aria-required", "true");
    expect(textarea).not.toHaveAttribute("aria-invalid");
    expect(textarea).toHaveAttribute("placeholder", "Type anything you want people to read…");
    expect(textarea.value).toBe("Hello world");

    const helper = screen.getByText("Encoded directly as plain text.");
    expect(textarea).toHaveAttribute("aria-describedby", helper.id);

    expect(textarea.className).toContain("resize-none");
    expect(textarea.className).toContain("rounded-[12px]");
    expect(textarea.className).toContain("py-2.5");
    expect(textarea.className).toContain("leading-relaxed");
    expect(textarea.className).toContain("focus:shadow-brutal");
    expect(textarea.className).not.toContain("outline-none");

    fireEvent.change(textarea, { target: { value: "Updated message" } });
    expect(onChange).toHaveBeenCalledWith("Updated message");

    fireEvent.blur(textarea);
    expect(onBlur).toHaveBeenCalledTimes(1);

    rerender(
      <TextArea
        label="Your message"
        value="Updated message"
        onChange={onChange}
        rows={6}
      />,
    );
    expect(screen.getByLabelText(/Your message/i)).toHaveAttribute("rows", "6");
  });

  it("wires aria-invalid, aria-describedby, role=alert, errorAction, and suppresses errors when disabled", () => {
    const onChange = vi.fn();
    const onFix = vi.fn();
    const { rerender } = render(
      <TextArea
        label="Your message"
        value=""
        onChange={onChange}
        error="Type something to encode"
        errorAction={{ label: "Insert sample", onClick: onFix }}
        helper="Hidden while error is shown."
      />,
    );

    const textarea = screen.getByLabelText(/Your message/i);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Type something to encode");
    expect(textarea).toHaveAttribute("aria-invalid", "true");
    expect(textarea).toHaveAttribute("aria-describedby", alert.id);
    expect(textarea.className).toContain("border-danger");
    expect(textarea.className).toContain("focus:ring-2");
    expect(textarea.className).toContain("focus:ring-danger/25");
    expect(screen.queryByText("Hidden while error is shown.")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Insert sample" }));
    expect(onFix).toHaveBeenCalledTimes(1);

    // Without errorAction, only the alert renders
    rerender(
      <TextArea
        label="Your message"
        value=""
        onChange={onChange}
        error="Type something to encode"
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Type something to encode");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();

    // When disabled, error state and role="alert" are suppressed
    rerender(
      <TextArea
        label="Your message"
        value=""
        onChange={onChange}
        error="Type something to encode"
        disabled
      />,
    );
    const disabledTextarea = screen.getByLabelText(/Your message/i);
    expect(disabledTextarea).toBeDisabled();
    expect(disabledTextarea).not.toHaveAttribute("aria-invalid");
    expect(disabledTextarea).not.toHaveAttribute("aria-describedby");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
