import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const PRODUCTION_CSP =
  "default-src 'self'; script-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' data:; connect-src 'self'; base-uri 'self'; form-action 'self'; worker-src 'self' blob:; object-src 'none';";

const FAVICON_DATA_URI =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%231C1C1A'/%3E%3Cpath fill='%23F0EEDF' d='M6 6h8v8H6zm2 2v4h4V8zm10-2h8v8h-8zm2 2v4h4V8zM6 18h8v8H6zm2 2v4h4v-4zm12-2h2v2h-2zm4 0h2v2h-2zm-4 4h2v2h-2zm4 0h2v2h-2zm0 4h2v2h-2zm-4 0h2v2h-2z'/%3E%3Crect x='20' y='20' width='4' height='4' fill='%23FE492A'/%3E%3C/svg%3E";

const OG_IMAGE_URL =
  "https://raw.githubusercontent.com/RUN-APPAREL/stitchcode/main/docs/assets/og-image.png";

/**
 * Loads the single-source-of-truth B2B route registry.
 */
export function loadB2BData(rootDir = process.cwd()) {
  const raw = readFileSync(resolve(rootDir, "src/data/b2bPages.json"), "utf8");
  const data = JSON.parse(raw);
  const envSiteUrl = (process.env.VITE_SITE_URL || process.env.SITE_URL)?.trim().replace(/\/+$/, "");
  return {
    ...data,
    siteBaseUrl: envSiteUrl || data.siteBaseUrl.replace(/\/+$/, ""),
  };
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function escapeJsonLd(obj) {
  return JSON.stringify(obj).replaceAll("<", "\\u003c");
}

function canonicalUrl(siteBaseUrl, routePath) {
  const normalized = routePath.startsWith("/") ? routePath : `/${routePath}`;
  return `${siteBaseUrl}${normalized}`;
}

function renderBrandIcon(size = 18) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="5" height="5" x="3" y="3" rx="1"/><rect width="5" height="5" x="16" y="3" rx="1"/><rect width="5" height="5" x="3" y="16" rx="1"/><path d="M21 16h-3a2 2 0 0 0-2 2v3"/><path d="M21 21v.01"/><path d="M12 7v3a2 2 0 0 1-2 2H7"/><path d="M3 12h.01"/><path d="M12 3h.01"/><path d="M12 16v.01"/><path d="M16 12h1"/><path d="M21 12v.01"/><path d="M12 21v-1"/></svg>`;
}

/**
 * Builds the structured JSON-LD graph for a B2B landing page.
 */
function buildStructuredData(data, page) {
  const rootUrl = canonicalUrl(data.siteBaseUrl, "/");
  const pageUrl = canonicalUrl(data.siteBaseUrl, page.path);

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "TechArticle",
        headline: page.h1,
        description: page.description,
        url: pageUrl,
        inLanguage: "en",
        audience: {
          "@type": "BusinessAudience",
          audienceType: "Sportswear and apparel manufacturers, trim suppliers, and compliance teams",
        },
        publisher: {
          "@type": "Organization",
          name: "RUN STITCHCODE",
          url: rootUrl,
        },
        mainEntityOfPage: {
          "@type": "WebPage",
          "@id": pageUrl,
        },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: "RUN STITCHCODE Studio",
            item: rootUrl,
          },
          {
            "@type": "ListItem",
            position: 2,
            name: page.navLabel,
            item: pageUrl,
          },
        ],
      },
      {
        "@type": "FAQPage",
        mainEntity: page.faqs.map((faq) => ({
          "@type": "Question",
          name: faq.q,
          acceptedAnswer: {
            "@type": "Answer",
            text: faq.a,
          },
        })),
      },
    ],
  };
}

/**
 * Renders complete semantic HTML for a pre-rendered B2B landing page.
 * Emits zero inline executable scripts so strict CSP holds everywhere.
 */
export function renderB2BLandingPage(data, slug) {
  const page = data.pages.find((p) => p.slug === slug);
  if (!page) {
    throw new Error(`Unknown B2B landing page slug: ${slug}`);
  }

  const pageUrl = canonicalUrl(data.siteBaseUrl, page.path);
  const studioCtaHref = `../?preset=${encodeURIComponent(page.preset)}&substrate=${encodeURIComponent(page.substrate)}#studio`;
  const otherPages = data.pages.filter((p) => p.slug !== page.slug);
  const structuredData = escapeJsonLd(buildStructuredData(data, page));

  const navLinks = data.pages
    .map((item) => {
      const isCurrent = item.slug === page.slug;
      const cls = isCurrent
        ? "text-[12px] font-extrabold uppercase tracking-[0.08em] text-accent2 underline decoration-2 underline-offset-4"
        : "text-[12px] font-extrabold uppercase tracking-[0.08em] text-ink-dim transition-colors hover:text-accent2";
      return `<a href="../${escapeHtml(item.slug)}/" class="${cls}"${isCurrent ? ' aria-current="page"' : ""}>${escapeHtml(item.shortLabel)}</a>`;
    })
    .join("\n            ");

  const specRows = page.specs
    .map(
      (row) => `
                <tr class="border-t border-line-soft align-top">
                  <th scope="row" class="px-4 py-3.5 text-left font-mono text-[11px] font-bold uppercase tracking-[0.08em] text-ink">${escapeHtml(row.metric)}</th>
                  <td class="px-4 py-3.5 text-[13px] font-extrabold text-accent2">${escapeHtml(row.target)}</td>
                  <td class="px-4 py-3.5 text-[13px] font-medium leading-relaxed text-ink-dim">${escapeHtml(row.reason)}</td>
                </tr>`,
    )
    .join("");

  const sectionCards = page.sections
    .map(
      (sec, idx) => `
            <article class="relative overflow-hidden rounded-[14px] border-[1.5px] border-ink bg-surface p-6 shadow-brutal-sm">
              <div class="absolute inset-x-0 top-0 h-[5px] bg-accent"></div>
              <div class="mb-3 flex items-center justify-between">
                <span class="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-accent2">Spec 0${idx + 1}</span>
                <span class="h-2.5 w-2.5 rotate-45 bg-accent" aria-hidden="true"></span>
              </div>
              <h3 class="mb-2 font-display text-[18px] font-black tracking-tight text-ink">${escapeHtml(sec.title)}</h3>
              <p class="text-[13.5px] font-medium leading-relaxed text-ink-dim">${escapeHtml(sec.body)}</p>
            </article>`,
    )
    .join("");

  const checklistItems = page.checklist
    .map(
      (item, idx) => `
            <li class="flex items-start gap-3 rounded-[12px] border-[1.5px] border-ink bg-surface px-4 py-3.5 shadow-brutal-sm">
              <span class="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-[1.5px] border-ink bg-accent font-mono text-[10px] font-bold text-accent-ink">0${idx + 1}</span>
              <span class="text-[13.5px] font-semibold leading-relaxed text-ink">${escapeHtml(item)}</span>
            </li>`,
    )
    .join("");

  const faqItems = page.faqs
    .map(
      (faq, idx) => `
            <details class="overflow-hidden rounded-[12px] border-[1.5px] border-ink bg-surface shadow-brutal-sm"${idx === 0 ? " open" : ""}>
              <summary class="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 text-[14px] font-black tracking-tight text-ink">
                <span>${escapeHtml(faq.q)}</span>
                <span class="font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-accent2" aria-hidden="true">+</span>
              </summary>
              <p class="border-t border-line-soft px-5 py-4 text-[13.5px] font-medium leading-relaxed text-ink-dim">${escapeHtml(faq.a)}</p>
            </details>`,
    )
    .join("");

  const relatedCards = otherPages
    .map(
      (rel) => `
            <a href="../${escapeHtml(rel.slug)}/" class="group block rounded-[14px] border-[1.5px] border-ink bg-surface p-5 shadow-brutal-sm transition-transform hover:-translate-y-0.5 hover:shadow-brutal">
              <span class="block font-mono text-[9.5px] font-bold uppercase tracking-[0.16em] text-accent2">${escapeHtml(rel.eyebrow)}</span>
              <span class="mt-2 block font-display text-[17px] font-black tracking-tight text-ink group-hover:text-accent2">${escapeHtml(rel.navLabel)}</span>
              <span class="mt-1.5 block text-[12.5px] font-medium leading-relaxed text-ink-dim">${escapeHtml(rel.description)}</span>
            </a>`,
    )
    .join("");

  const footerGuideLinks = data.pages
    .map(
      (item) => `
              <li><a href="../${escapeHtml(item.slug)}/" class="text-[12.5px] font-semibold text-bg/80 transition-colors hover:text-accent"${item.slug === page.slug ? ' aria-current="page"' : ""}>${escapeHtml(item.navLabel)}</a></li>`,
    )
    .join("");

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(page.title)}</title>
    <meta name="description" content="${escapeHtml(page.description)}" />
    <link rel="canonical" href="${escapeHtml(pageUrl)}" />
    <meta name="theme-color" content="#1c1c1a" />
    <meta http-equiv="Content-Security-Policy" content="${PRODUCTION_CSP}" />

    <meta property="og:type" content="article" />
    <meta property="og:title" content="${escapeHtml(page.title)}" />
    <meta property="og:description" content="${escapeHtml(page.description)}" />
    <meta property="og:url" content="${escapeHtml(pageUrl)}" />
    <meta property="og:image" content="${OG_IMAGE_URL}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:image" content="${OG_IMAGE_URL}" />

    <link rel="icon" type="image/svg+xml" href="${FAVICON_DATA_URI}" />
    <link rel="manifest" href="../manifest.webmanifest" />
    <link rel="apple-touch-icon" sizes="180x180" href="../icons/apple-touch-icon.png" />
    <meta name="color-scheme" content="light" />
    <link rel="stylesheet" href="/src/landing.css" />
    <script type="application/ld+json">${structuredData}</script>
  </head>
  <body class="bg-bg text-ink">
    <div class="relative min-h-screen bg-bg text-ink">
      <div class="bg-blueprint pointer-events-none fixed inset-0 z-0" aria-hidden="true"></div>
      <div class="bg-noise pointer-events-none fixed inset-0 z-0 opacity-60" aria-hidden="true"></div>

      <div class="relative z-10 flex min-h-screen flex-col">
        <header class="sticky top-0 z-50 border-b-[1.5px] border-ink bg-bg/90 backdrop-blur-md">
          <div class="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-3 sm:px-8">
            <a href="../" class="flex items-center gap-2.5">
              <span class="flex h-9 w-9 items-center justify-center rounded-[10px] border-[1.5px] border-ink bg-ink text-bg shadow-brutal-accent">
                ${renderBrandIcon(19)}
              </span>
              <span class="leading-none">
                <span class="block font-display text-[16px] font-black tracking-tight">
                  RUN <span class="text-accent2">STITCH</span>CODE
                </span>
                <span class="block font-mono text-[8.5px] font-bold uppercase tracking-[0.28em] text-ink-muted">
                  qr code studio
                </span>
              </span>
            </a>

            <nav aria-label="Primary" class="flex flex-wrap items-center gap-4 sm:gap-5">
              <a href="../#studio" class="text-[12px] font-extrabold uppercase tracking-[0.08em] text-ink-dim transition-colors hover:text-accent2">QR Studio</a>
              ${navLinks}
            </nav>

            <a href="${escapeHtml(studioCtaHref)}" class="inline-flex items-center gap-2 rounded-full border-[1.5px] border-ink bg-ink px-4 py-2 font-mono text-[10.5px] font-bold uppercase tracking-[0.1em] text-bg shadow-brutal-sm transition-transform hover:-translate-y-0.5">
              Open Studio &rarr;
            </a>
          </div>
        </header>

        <main class="mx-auto w-full max-w-6xl flex-1 px-5 py-12 sm:px-8 lg:py-16">
          <nav aria-label="Breadcrumb" class="mb-6 flex items-center gap-2 font-mono text-[10.5px] font-bold uppercase tracking-[0.14em] text-ink-muted">
            <a href="../" class="hover:text-accent2">RUN STITCHCODE</a>
            <span aria-hidden="true">/</span>
            <span class="text-ink">${escapeHtml(page.navLabel)}</span>
          </nav>

          <section class="rounded-[18px] border-[1.5px] border-ink bg-surface p-7 shadow-brutal sm:p-10">
            <div class="mb-4 flex flex-wrap items-center gap-2">
              <span class="inline-flex items-center rounded-[6px] border-[1.5px] border-ink bg-accent px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-accent-ink">
                ${escapeHtml(page.eyebrow)}
              </span>
              <span class="inline-flex items-center rounded-[6px] border border-ok/40 bg-ok/10 px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-ok">
                100% offline · zero cloud
              </span>
            </div>

            <h1 class="max-w-4xl font-display text-[clamp(30px,4.8vw,54px)] font-black leading-[1.02] tracking-[-0.025em] text-ink">
              ${escapeHtml(page.h1)}
            </h1>

            <p class="mt-5 max-w-3xl text-[15.5px] font-semibold leading-relaxed text-ink-dim">
              ${escapeHtml(page.lead)}
            </p>

            <div class="mt-8 flex flex-wrap items-center gap-3.5">
              <a href="${escapeHtml(studioCtaHref)}" class="inline-flex items-center gap-2 rounded-full border-[1.5px] border-ink bg-ink px-6 py-3 font-mono text-[11.5px] font-bold uppercase tracking-[0.1em] text-bg shadow-brutal-accent transition-transform hover:-translate-y-0.5">
                ${escapeHtml(page.ctaLabel)} &rarr;
              </a>
              <a href="../" class="inline-flex items-center gap-2 rounded-full border-[1.5px] border-ink bg-bg px-5 py-3 font-mono text-[11px] font-bold uppercase tracking-[0.1em] text-ink shadow-brutal-sm transition-transform hover:-translate-y-0.5">
                Back to Interactive Studio
              </a>
            </div>
          </section>

          <section class="mt-12" aria-labelledby="specs-heading">
            <div class="mb-5">
              <span class="inline-block font-mono text-[10.5px] font-bold uppercase tracking-[0.16em] text-accent2">Production Parameters</span>
              <h2 id="specs-heading" class="mt-1 font-display text-[clamp(24px,3vw,34px)] font-black tracking-tight text-ink">
                Recommended Print &amp; Scan Specifications
              </h2>
            </div>

            <div class="overflow-x-auto rounded-[14px] border-[1.5px] border-ink bg-surface shadow-brutal-sm">
              <table class="w-full min-w-[600px] border-collapse">
                <thead>
                  <tr class="bg-surface2 text-left">
                    <th scope="col" class="px-4 py-3 font-mono text-[10.5px] font-bold uppercase tracking-[0.14em] text-ink-muted">Parameter</th>
                    <th scope="col" class="px-4 py-3 font-mono text-[10.5px] font-bold uppercase tracking-[0.14em] text-ink-muted">Production Target</th>
                    <th scope="col" class="px-4 py-3 font-mono text-[10.5px] font-bold uppercase tracking-[0.14em] text-ink-muted">Why It Matters</th>
                  </tr>
                </thead>
                <tbody>${specRows}
                </tbody>
              </table>
            </div>
          </section>

          <section class="mt-12" aria-labelledby="workflow-heading">
            <div class="mb-5">
              <span class="inline-block font-mono text-[10.5px] font-bold uppercase tracking-[0.16em] text-accent2">Manufacturing Guidance</span>
              <h2 id="workflow-heading" class="mt-1 font-display text-[clamp(24px,3vw,34px)] font-black tracking-tight text-ink">
                Pre-Press Engineering Notes
              </h2>
            </div>

            <div class="grid gap-5 md:grid-cols-3">${sectionCards}
            </div>
          </section>

          <section class="mt-12" aria-labelledby="checklist-heading">
            <div class="mb-5">
              <span class="inline-block font-mono text-[10.5px] font-bold uppercase tracking-[0.16em] text-accent2">Factory Sign-Off</span>
              <h2 id="checklist-heading" class="mt-1 font-display text-[clamp(24px,3vw,34px)] font-black tracking-tight text-ink">
                Pre-Production Verification Checklist
              </h2>
            </div>

            <ol class="space-y-3">${checklistItems}
            </ol>
          </section>

          <section class="mt-12" aria-labelledby="faq-heading">
            <div class="mb-5">
              <span class="inline-block font-mono text-[10.5px] font-bold uppercase tracking-[0.16em] text-accent2">Technical FAQ</span>
              <h2 id="faq-heading" class="mt-1 font-display text-[clamp(24px,3vw,34px)] font-black tracking-tight text-ink">
                Common Production Questions
              </h2>
            </div>

            <div class="space-y-3">${faqItems}
            </div>
          </section>

          <section class="mt-12" aria-labelledby="related-heading">
            <div class="mb-5 flex flex-wrap items-end justify-between gap-4">
              <div>
                <span class="inline-block font-mono text-[10.5px] font-bold uppercase tracking-[0.16em] text-accent2">Apparel QR Library</span>
                <h2 id="related-heading" class="mt-1 font-display text-[clamp(22px,2.8vw,30px)] font-black tracking-tight text-ink">
                  Related Garment Manufacturing Guides
                </h2>
              </div>
              <a href="${escapeHtml(studioCtaHref)}" class="font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-accent2 underline decoration-2 underline-offset-4">
                Launch QR Studio &rarr;
              </a>
            </div>

            <div class="grid gap-4 md:grid-cols-3">${relatedCards}
            </div>
          </section>
        </main>

        <footer class="mt-16 border-t-[1.5px] border-ink bg-ink text-bg">
          <div class="mx-auto grid max-w-6xl gap-8 px-5 py-10 sm:px-8 md:grid-cols-[1.2fr_1.5fr_auto] md:items-start">
            <div class="space-y-3">
              <a href="../" class="inline-flex items-center gap-2.5">
                <span class="flex h-8 w-8 items-center justify-center rounded-[8px] border-[1.5px] border-bg/40 bg-bg text-ink">
                  ${renderBrandIcon(16)}
                </span>
                <span>
                  <span class="block font-display text-[15px] font-black tracking-tight">
                    RUN <span class="text-accent">STITCH</span>CODE
                  </span>
                  <span class="block font-mono text-[9px] font-bold uppercase tracking-[0.24em] text-bg/55">
                    built local-first
                  </span>
                </span>
              </a>
              <p class="max-w-[320px] text-[12.5px] font-semibold leading-relaxed text-bg/70">
                Everything is generated right in your browser.
                <span class="text-accent"> Nothing you create ever leaves this device.</span>
              </p>
            </div>

            <nav aria-label="Apparel QR guides">
              <h2 class="mb-3 font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-bg/55">Apparel QR Guides</h2>
              <ul class="grid gap-2 sm:grid-cols-2">
                <li><a href="../" class="text-[12.5px] font-semibold text-bg/80 transition-colors hover:text-accent">Interactive QR Studio</a></li>${footerGuideLinks}
              </ul>
            </nav>

            <div class="flex flex-wrap gap-2">
              <span class="inline-flex items-center gap-1.5 rounded-[5px] border border-bg/35 px-2 py-[3px] font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-bg/85">
                ✓ no trackers
              </span>
              <span class="inline-flex items-center gap-1.5 rounded-[5px] border border-bg/35 px-2 py-[3px] font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-bg/85">
                ✓ no cloud
              </span>
            </div>
          </div>
        </footer>
      </div>
    </div>
  </body>
</html>
`;
}

/**
 * Renders a self-contained static 404.html that works at ANY URL path depth
 * on Docker nginx and GitHub Pages with zero external asset dependencies
 * and zero inline executable scripts.
 */
export function render404Page(data) {
  const guideLinks = data.pages
    .map(
      (item) =>
        `<li><a href="./${escapeHtml(item.slug)}/">${escapeHtml(item.navLabel)}</a></li>`,
    )
    .join("\n          ");

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>404 — Page Not Found | RUN STITCHCODE</title>
    <meta name="description" content="The requested RUN STITCHCODE page could not be found. Return to the offline QR code studio or browse apparel QR proofing guides." />
    <meta name="robots" content="noindex" />
    <meta name="theme-color" content="#1c1c1a" />
    <meta http-equiv="Content-Security-Policy" content="${PRODUCTION_CSP}" />
    <link rel="icon" type="image/svg+xml" href="${FAVICON_DATA_URI}" />
    <style>
      :root {
        --bg: #f0eedf;
        --surface: #f9f7ea;
        --ink: #1c1c1a;
        --ink-dim: #4b4b43;
        --accent: #fe492a;
        --accent2: #16336f;
      }
      * { box-sizing: border-box; }
      body {
        margin: 0;
        min-height: 100vh;
        display: flex;
        flex-direction: column;
        background: var(--bg);
        color: var(--ink);
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        line-height: 1.5;
      }
      main {
        width: 100%;
        max-width: 720px;
        margin: auto;
        padding: 3rem 1.25rem;
      }
      .card {
        background: var(--surface);
        border: 1.5px solid var(--ink);
        border-radius: 16px;
        padding: 2rem;
        box-shadow: 4px 4px 0 0 var(--ink);
      }
      .badge {
        display: inline-block;
        background: var(--accent);
        color: var(--ink);
        border: 1.5px solid var(--ink);
        border-radius: 6px;
        padding: 0.2rem 0.6rem;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 0.72rem;
        font-weight: 700;
        letter-spacing: 0.14em;
        text-transform: uppercase;
      }
      h1 {
        margin: 1rem 0 0.75rem;
        font-size: clamp(1.9rem, 5vw, 2.75rem);
        line-height: 1.05;
        letter-spacing: -0.025em;
      }
      p {
        margin: 0 0 1.5rem;
        color: var(--ink-dim);
        font-size: 0.98rem;
        font-weight: 500;
      }
      .cta {
        display: inline-block;
        background: var(--ink);
        color: var(--bg);
        text-decoration: none;
        border: 1.5px solid var(--ink);
        border-radius: 999px;
        padding: 0.65rem 1.25rem;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 0.76rem;
        font-weight: 700;
        letter-spacing: 0.1em;
        text-transform: uppercase;
        box-shadow: 3px 3px 0 0 var(--accent);
      }
      .guides {
        margin-top: 2rem;
        padding-top: 1.25rem;
        border-top: 1px dashed rgba(28, 28, 26, 0.25);
      }
      .guides h2 {
        margin: 0 0 0.75rem;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 0.72rem;
        letter-spacing: 0.14em;
        text-transform: uppercase;
        color: var(--accent2);
      }
      ul {
        list-style: none;
        margin: 0;
        padding: 0;
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
        gap: 0.5rem 1rem;
      }
      li a {
        color: var(--ink);
        font-weight: 700;
        font-size: 0.9rem;
        text-decoration: underline;
        text-underline-offset: 3px;
      }
      li a:hover { color: var(--accent2); }
    </style>
  </head>
  <body>
    <main>
      <div class="card">
        <span class="badge">HTTP 404 · Route Not Found</span>
        <h1>This page is not on the roll.</h1>
        <p>
          The URL you requested does not match an active RUN STITCHCODE studio route or apparel QR guide.
          Return to the offline QR studio or jump directly to one of our B2B print proofing specifications below.
        </p>
        <a class="cta" href="./">Open RUN STITCHCODE Studio &rarr;</a>
        <nav class="guides" aria-label="Apparel QR guides">
          <h2>Available Apparel QR Guides</h2>
          <ul>
          ${guideLinks}
          </ul>
        </nav>
      </div>
    </main>
  </body>
</html>
`;
}

/**
 * Generates the build-time route manifest object so sitemap.xml and
 * internal navigation remain synchronized.
 */
export function buildRouteManifest(data) {
  const routes = [
    {
      id: "index",
      path: data.root.path,
      entry: "index.html",
      title: data.root.title,
      description: data.root.description,
      canonical: canonicalUrl(data.siteBaseUrl, data.root.path),
      navLabel: data.root.navLabel,
      kind: "studio",
    },
    ...data.pages.map((page) => ({
      id: page.slug,
      path: page.path,
      entry: `${page.slug}/index.html`,
      title: page.title,
      description: page.description,
      canonical: canonicalUrl(data.siteBaseUrl, page.path),
      navLabel: page.navLabel,
      preset: page.preset,
      substrate: page.substrate,
      kind: "b2b-landing",
    })),
  ];

  return {
    siteBaseUrl: data.siteBaseUrl,
    routes,
  };
}

/**
 * Generates sitemap.xml directly from the route manifest.
 */
export function buildSitemapXml(manifest) {
  const urls = manifest.routes
    .map((route) => {
      const priority = route.kind === "studio" ? "1.0" : "0.8";
      return `  <url>
    <loc>${escapeHtml(route.canonical)}</loc>
    <changefreq>monthly</changefreq>
    <priority>${priority}</priority>
  </url>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`;
}
