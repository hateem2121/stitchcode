import b2bData from "../data/b2bPages.json";
import type { StudioPresetId, SubstrateId } from "./studioPresets";

export interface B2BPageSpecRow {
  metric: string;
  target: string;
  reason: string;
}

export interface B2BPageSection {
  title: string;
  body: string;
}

export interface B2BPageFaq {
  q: string;
  a: string;
}

export interface B2BPageRoute {
  slug: string;
  path: string;
  navLabel: string;
  shortLabel: string;
  title: string;
  description: string;
  eyebrow: string;
  h1: string;
  lead: string;
  ctaLabel: string;
  preset: StudioPresetId;
  substrate: SubstrateId;
  specs: B2BPageSpecRow[];
  sections: B2BPageSection[];
  checklist: string[];
  faqs: B2BPageFaq[];
}

export const SITE_BASE_URL: string = b2bData.siteBaseUrl;

export const ROOT_ROUTE = b2bData.root;

export const B2B_PAGES: readonly B2BPageRoute[] = b2bData.pages as B2BPageRoute[];

/**
 * Builds a relative href from the root studio page (`index.html`) to a B2B
 * landing page so links resolve cleanly under both `/` and `/stitchcode/`.
 */
export function b2bHrefFromRoot(slug: string): string {
  return `./${slug}/`;
}
