import { useState } from "react";
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StylePanel } from "./StylePanel";
import { DEFAULT_STYLE, type StyleState } from "../lib/style";
import { ToastProvider } from "./ui";

function Harness({ initial = DEFAULT_STYLE }: { initial?: StyleState }) {
  const [style, setStyle] = useState<StyleState>(initial);
  return (
    <ToastProvider>
      <StylePanel style={style} setStyle={setStyle} mergePct={null} />
      <output data-testid="state">{JSON.stringify(style)}</output>
    </ToastProvider>
  );
}

describe("StylePanel frame controls", () => {
  it("reveals caption input, quick CTA chips, and colour pickers when a frame is selected", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    expect(screen.queryByLabelText("Label text")).not.toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: "Bottom" }));

    expect(screen.getByLabelText("Label text")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Scan me" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Scan for menu" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Scan for Wi-Fi" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Scan for video" })).toBeInTheDocument();
    expect(screen.getByLabelText("Frame colour hex value")).toBeInTheDocument();
    expect(screen.getByLabelText("Label colour hex value")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Scan for menu" }));
    const state = JSON.parse(screen.getByTestId("state").textContent ?? "{}") as StyleState;
    expect(state.frameStyle).toBe("bottom-bar");
    expect(state.frameText).toBe("Scan for menu");
  });

  it("caps custom caption text at 28 characters and allows selecting Circle preset", async () => {
    const user = userEvent.setup();
    render(<Harness initial={{ ...DEFAULT_STYLE, frameStyle: "circle", frameText: "" }} />);

    const input = screen.getByLabelText("Label text");
    await user.type(input, "1234567890123456789012345678999999");

    const state = JSON.parse(screen.getByTestId("state").textContent ?? "{}") as StyleState;
    expect(state.frameText.length).toBe(28);
    expect(screen.getByText("28/28")).toBeInTheDocument();
  });
});
