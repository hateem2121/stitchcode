import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { RecentBuilds } from "./RecentBuilds";
import { DEFAULT_STYLE } from "../lib/style";
import { DEFAULT_FORMS } from "../lib/payloads";
import type { HistoryItem } from "../lib/history";

function makeItem(id: string, label: string, styleOverrides: Partial<typeof DEFAULT_STYLE>): HistoryItem {
  return {
    id,
    type: "url",
    label,
    payload: `https://stitchcode.run/${id}`,
    forms: DEFAULT_FORMS,
    style: { ...DEFAULT_STYLE, ...styleOverrides },
    ts: Date.now(),
  };
}

describe("RecentBuilds component", () => {
  it("applies luminance-adaptive checkerboard classes to transparent thumbnails", () => {
    const history: HistoryItem[] = [
      makeItem("dark-ink", "Dark Ink Build", { fg: "#1c1c1a", transparentBg: true }),
      makeItem("light-ink", "Light Ink Build", { fg: "#ffffff", transparentBg: true }),
      makeItem("opaque", "Opaque Build", { fg: "#1c1c1a", transparentBg: false }),
    ];

    render(
      <RecentBuilds
        history={history}
        onRestore={vi.fn()}
        onTogglePin={vi.fn()}
        onRename={vi.fn()}
        onRemove={vi.fn()}
        onClearAll={vi.fn()}
      />,
    );

    const darkBtn = screen.getByRole("button", { name: /Restore Dark Ink Build/i });
    expect(darkBtn).toHaveClass("bg-checkerboard-sm", "bg-checkerboard-light");
    expect(darkBtn).not.toHaveClass("bg-checkerboard-dark");

    const lightBtn = screen.getByRole("button", { name: /Restore Light Ink Build/i });
    expect(lightBtn).toHaveClass("bg-checkerboard-sm", "bg-checkerboard-dark");
    expect(lightBtn).not.toHaveClass("bg-checkerboard-light");

    const opaqueBtn = screen.getByRole("button", { name: /Restore Opaque Build/i });
    expect(opaqueBtn).not.toHaveClass("bg-checkerboard-sm");
    expect(opaqueBtn).not.toHaveClass("bg-checkerboard-light");
    expect(opaqueBtn).not.toHaveClass("bg-checkerboard-dark");
  });
});
