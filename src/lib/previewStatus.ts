import type { ScanVerification } from "./useScanVerification";

export type PreviewStatusState = "error" | "warn" | "testing" | "verified";

export interface PreviewStatus {
  state: PreviewStatusState;
  /** Desktop header telemetry badge label */
  label: string;
  /** Concise mobile preview bar label */
  mobileLabel: string;
  /** Tele badge tone */
  badgeTone: "danger" | "warn" | "neutral" | "ok";
  /** IndustrialCard top stripe CSS color */
  stripe: string;
  /** Status dot utility classes (solid on error/warn, pulsing on testing/verified) */
  dotClass: string;
  /** Mobile bar status text utility class */
  textClass: string;
}

export interface DerivePreviewStatusParams {
  hasValidationErrors: boolean;
  hasMatrix: boolean;
  verification: Pick<ScanVerification, "checks" | "passed" | "decode" | "verified">;
  /** When true, keeps the prior verified stripe color during pending decode */
  wasVerified?: boolean;
}

export function derivePreviewStatus({
  hasValidationErrors,
  hasMatrix,
  verification,
  wasVerified = false,
}: DerivePreviewStatusParams): PreviewStatus {
  if (hasValidationErrors || !hasMatrix) {
    return {
      state: "error",
      label: "fix errors to export",
      mobileLabel: "fix errors",
      badgeTone: "danger",
      stripe: "var(--t-danger)",
      dotClass: "bg-danger",
      textClass: "text-danger",
    };
  }

  if (verification.passed < verification.checks.length) {
    return {
      state: "warn",
      label: "check the notes below",
      mobileLabel: "check notes",
      badgeTone: "warn",
      stripe: "var(--t-warn)",
      dotClass: "bg-warn",
      textClass: "text-warn",
    };
  }

  if (verification.decode?.status === "testing") {
    return {
      state: "testing",
      label: "checking scan...",
      mobileLabel: "checking...",
      badgeTone: "neutral",
      stripe: wasVerified ? "var(--t-ok)" : "var(--t-line)",
      dotClass: "bg-ink-muted pulse-dot",
      textClass: "text-ink-muted",
    };
  }

  if (verification.verified) {
    return {
      state: "verified",
      label: "✓ ready to scan",
      mobileLabel: "ready to scan",
      badgeTone: "ok",
      stripe: "var(--t-ok)",
      dotClass: "bg-ok pulse-dot",
      textClass: "text-ok",
    };
  }

  return {
    state: "warn",
    label: "check the notes below",
    mobileLabel: "check notes",
    badgeTone: "warn",
    stripe: "var(--t-warn)",
    dotClass: "bg-warn",
    textClass: "text-warn",
  };
}
