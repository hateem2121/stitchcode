import { afterEach, describe, expect, it, vi } from "vitest";
import {
  __resetWebMcpForTests,
  buildWebMcpTools,
  registerWebMcpTools,
  type WebMcpToolDefinition,
} from "./webmcp";

afterEach(() => {
  __resetWebMcpForTests();
  delete (navigator as Navigator & { modelContext?: unknown }).modelContext;
  delete (document as Document & { modelContext?: unknown }).modelContext;
});

describe("WebMCP 2026 local tool registration", () => {
  it("no-ops safely when modelContext is unavailable", () => {
    expect(registerWebMcpTools()).toBe(false);
  });

  it("registers 3 schema-valid offline tools via navigator.modelContext and executes them locally", async () => {
    const registered: WebMcpToolDefinition[] = [];
    (navigator as Navigator & { modelContext?: { registerTool: (t: WebMcpToolDefinition) => void } }).modelContext = {
      registerTool: vi.fn((tool: WebMcpToolDefinition) => {
        registered.push(tool);
      }),
    };

    expect(registerWebMcpTools()).toBe(true);
    expect(registered).toHaveLength(3);
    expect(registered.map((t) => t.name)).toEqual([
      "generate_qr_svg",
      "build_gs1_digital_link",
      "verify_qr_safety",
    ]);

    for (const tool of registered) {
      expect(tool.inputSchema.type).toBe("object");
      expect(tool.inputSchema.additionalProperties).toBe(false);
    }

    const gen = registered.find((t) => t.name === "generate_qr_svg")!;
    const genRes = (await gen.execute({ payload: "https://example.com", ec: "H" })) as {
      ok: boolean;
      svg: string;
      version: number;
    };
    expect(genRes.ok).toBe(true);
    expect(genRes.svg).toContain("<svg");
    expect(genRes.version).toBeGreaterThanOrEqual(1);

    const gs1 = registered.find((t) => t.name === "build_gs1_digital_link")!;
    const gs1Res = (await gs1.execute({
      domain: "id.example.com",
      gtin: "9506000134352",
      lot: "LOT42",
      expiry: "2028-02-29",
    })) as { ok: boolean; uri: string };
    expect(gs1Res.ok).toBe(true);
    expect(gs1Res.uri).toBe("https://id.example.com/01/09506000134352/10/LOT42?17=280229");

    const badGs1 = (await gs1.execute({
      domain: "id.example.com",
      gtin: "9506000134359",
    })) as { ok: boolean; errors: Record<string, string> };
    expect(badGs1.ok).toBe(false);
    expect(badGs1.errors["gs1.gtin"]).toBeTruthy();

    const verify = registered.find((t) => t.name === "verify_qr_safety")!;
    const verifyRes = (await verify.execute({
      payload: "https://example.com",
      fg: "#1c1c1a",
      bg: "#ffffff",
      widthMm: 50,
    })) as { ok: boolean; isoGrade: string; score: number };
    expect(verifyRes.ok).toBe(true);
    expect(verifyRes.isoGrade).toBe("A");
    expect(verifyRes.score).toBeGreaterThanOrEqual(3.5);
  });

  it("also detects document.modelContext fallback", () => {
    const spy = vi.fn();
    (document as Document & { modelContext?: { registerTool: (t: WebMcpToolDefinition) => void } }).modelContext = {
      registerTool: spy,
    };
    expect(registerWebMcpTools()).toBe(true);
    expect(spy).toHaveBeenCalledTimes(buildWebMcpTools().length);
  });
});
