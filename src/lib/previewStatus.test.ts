import { describe, it, expect } from "vitest";
import { derivePreviewStatus } from "./previewStatus";

const passingChecks = [
  { label: "Blank border", detail: "ok", pass: true },
  { label: "Dark vs light", detail: "ok", pass: true },
];

const failingChecks = [
  { label: "Blank border", detail: "too small", pass: false },
  { label: "Dark vs light", detail: "ok", pass: true },
];

describe("derivePreviewStatus", () => {
  it("returns error state with solid bg-danger dot and danger stripe on validation errors", () => {
    const status = derivePreviewStatus({
      hasValidationErrors: true,
      hasMatrix: true,
      verification: {
        checks: passingChecks,
        passed: 2,
        decode: { status: "pass" },
        verified: true,
      },
      wasVerified: true,
    });

    expect(status).toEqual({
      state: "error",
      label: "fix errors to export",
      mobileLabel: "fix errors",
      badgeTone: "danger",
      stripe: "var(--t-danger)",
      dotClass: "bg-danger",
      textClass: "text-danger",
    });
  });

  it("returns error state when matrix is missing even if validationErrors is empty", () => {
    const status = derivePreviewStatus({
      hasValidationErrors: false,
      hasMatrix: false,
      verification: {
        checks: [],
        passed: 0,
        decode: null,
        verified: false,
      },
    });

    expect(status.state).toBe("error");
    expect(status.dotClass).toBe("bg-danger");
    expect(status.stripe).toBe("var(--t-danger)");
    expect(status.label).toBe("fix errors to export");
  });

  it("returns neutral testing state during decode debounce when static checks pass", () => {
    const initial = derivePreviewStatus({
      hasValidationErrors: false,
      hasMatrix: true,
      verification: {
        checks: passingChecks,
        passed: 2,
        decode: { status: "testing" },
        verified: false,
      },
      wasVerified: false,
    });

    expect(initial).toEqual({
      state: "testing",
      label: "checking scan...",
      mobileLabel: "checking...",
      badgeTone: "neutral",
      stripe: "var(--t-line)",
      dotClass: "bg-ink-muted pulse-dot",
      textClass: "text-ink-muted",
    });

    const afterVerified = derivePreviewStatus({
      hasValidationErrors: false,
      hasMatrix: true,
      verification: {
        checks: passingChecks,
        passed: 2,
        decode: { status: "testing" },
        verified: false,
      },
      wasVerified: true,
    });

    expect(afterVerified.state).toBe("testing");
    expect(afterVerified.stripe).toBe("var(--t-ok)");
    expect(afterVerified.badgeTone).toBe("neutral");
    expect(afterVerified.dotClass).toBe("bg-ink-muted pulse-dot");
  });

  it("prioritizes failing static checks over pending decode testing", () => {
    const status = derivePreviewStatus({
      hasValidationErrors: false,
      hasMatrix: true,
      verification: {
        checks: failingChecks,
        passed: 1,
        decode: { status: "testing" },
        verified: false,
      },
      wasVerified: true,
    });

    expect(status.state).toBe("warn");
    expect(status.label).toBe("check the notes below");
    expect(status.badgeTone).toBe("warn");
    expect(status.stripe).toBe("var(--t-warn)");
    expect(status.dotClass).toBe("bg-warn");
  });

  it("returns warn state when decode fails even if static checks pass", () => {
    const status = derivePreviewStatus({
      hasValidationErrors: false,
      hasMatrix: true,
      verification: {
        checks: passingChecks,
        passed: 2,
        decode: { status: "fail", ms: 20 },
        verified: false,
      },
    });

    expect(status.state).toBe("warn");
    expect(status.label).toBe("check the notes below");
    expect(status.mobileLabel).toBe("check notes");
    expect(status.badgeTone).toBe("warn");
    expect(status.stripe).toBe("var(--t-warn)");
    expect(status.dotClass).toBe("bg-warn");
  });

  it("returns verified state when all checks and decode pass", () => {
    const status = derivePreviewStatus({
      hasValidationErrors: false,
      hasMatrix: true,
      verification: {
        checks: passingChecks,
        passed: 2,
        decode: { status: "pass", ms: 15 },
        verified: true,
      },
    });

    expect(status).toEqual({
      state: "verified",
      label: "✓ ready to scan",
      mobileLabel: "ready to scan",
      badgeTone: "ok",
      stripe: "var(--t-ok)",
      dotClass: "bg-ok pulse-dot",
      textClass: "text-ok",
    });
  });
});
