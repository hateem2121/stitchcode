import { DEFAULT_FORMS, type FormState } from "./payloads";
import { DEFAULT_STYLE, type StyleState } from "./style";

export const SUBSTRATE_IDS = ["white", "kraft", "knit", "cotton", "nylon"] as const;
export type SubstrateId = (typeof SUBSTRATE_IDS)[number];

export const STUDIO_PRESET_IDS = [
  "hangtag",
  "care-label",
  "dpp",
  "substrate-proofing",
] as const;
export type StudioPresetId = (typeof STUDIO_PRESET_IDS)[number];

interface StudioPresetConfig {
  substrate: SubstrateId;
  style: Partial<StyleState>;
  url?: string;
}

const PRESET_CONFIGS: Record<StudioPresetId, StudioPresetConfig> = {
  hangtag: {
    substrate: "kraft",
    style: { ec: "H", margin: 4, fg: "#1c1c1a", bg: "#ffffff" },
  },
  "care-label": {
    substrate: "cotton",
    style: { ec: "H", margin: 4, fg: "#1c1c1a", bg: "#ffffff", dotStyle: "square", cornerStyle: "square" },
  },
  dpp: {
    substrate: "white",
    style: { ec: "H", margin: 4, fg: "#1c1c1a", bg: "#ffffff" },
    url: "https://id.stitchcode.run/01/09506000134352/21/BATCH26",
  },
  "substrate-proofing": {
    substrate: "knit",
    style: { ec: "H", margin: 4, fg: "#1c1c1a", bg: "#ffffff", dotStyle: "square", cornerStyle: "square" },
  },
};

export interface StudioInitialConfig {
  substrate: SubstrateId;
  style: StyleState;
  forms: FormState;
  preset: StudioPresetId | null;
}

export function isSubstrateId(value: string | null): value is SubstrateId {
  return value !== null && (SUBSTRATE_IDS as readonly string[]).includes(value);
}

export function isStudioPresetId(value: string | null): value is StudioPresetId {
  return value !== null && (STUDIO_PRESET_IDS as readonly string[]).includes(value);
}

/**
 * Parses `?preset=...&substrate=...` from the studio URL so B2B landing pages
 * can deep-link directly into the matching substrate and print-safe defaults.
 * When no recognised query parameters are present, returns the unmodified defaults.
 */
export function parseStudioQuery(search: string): StudioInitialConfig {
  const params = new URLSearchParams(search);
  const rawPreset = params.get("preset");
  const rawSubstrate = params.get("substrate");

  const preset = isStudioPresetId(rawPreset) ? rawPreset : null;
  const presetCfg = preset ? PRESET_CONFIGS[preset] : null;

  const substrate: SubstrateId = isSubstrateId(rawSubstrate)
    ? rawSubstrate
    : presetCfg?.substrate ?? "white";

  const style: StyleState = presetCfg
    ? { ...DEFAULT_STYLE, ...presetCfg.style }
    : DEFAULT_STYLE;

  const forms: FormState = presetCfg?.url
    ? { ...DEFAULT_FORMS, url: presetCfg.url }
    : DEFAULT_FORMS;

  return { substrate, style, forms, preset };
}
