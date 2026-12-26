# RUN STITCHCODE

[![RUN STITCHCODE — QR code studio banner](https://raw.githubusercontent.com/RUN-APPAREL/stitchcode/main/docs/assets/banner.svg)](https://run-apparel.github.io/stitchcode/)

A friendly QR code studio that stitches your picture *into* the code — and
checks that it really scans. No servers, no accounts, and nothing you type
ever leaves the device.

[![CI](https://github.com/RUN-APPAREL/stitchcode/actions/workflows/ci.yml/badge.svg?style=for-the-badge)](https://github.com/RUN-APPAREL/stitchcode/actions/workflows/ci.yml)
[![Pages](https://img.shields.io/badge/Pages-ready-16336f?style=for-the-badge&logo=githubpages&logoColor=white&labelColor=1c1c1a)](https://run-apparel.github.io/stitchcode/)
[![Docker](https://img.shields.io/badge/Docker-image-073042?style=for-the-badge&logo=docker&logoColor=white&labelColor=1c1c1a)](https://github.com/RUN-APPAREL/stitchcode/pkgs/container/stitchcode)
[![Licence](https://img.shields.io/badge/Licence-MIT-fe492a?style=for-the-badge&labelColor=1c1c1a)](./LICENSE)
[![Runs offline](https://img.shields.io/badge/Runs-100%25_offline-132a22?style=for-the-badge&logo=wifi&logoColor=white&labelColor=1c1c1a)](#why-it-is-safe)

---

## What is this?

**RUN STITCHCODE** is a web app where anyone — even a 5th grader — can build a
QR code in about one minute. It runs **entirely inside the browser**: there is no
server, no account, and nothing typed ever leaves the device.

Its signature trick is the **Stitch**: a picture is woven *under* the code's
dots instead of pasted on top, so the code stays 100% readable.

```
   your picture          fine halftone           code painted on top
  ┌────────────┐       ┌────────────┐          ┌────────────┐
  │            │       │ ▓░▒▓░░▒▓░░ │          │ ▓░▒▓░░▒▓░░ │
  │   (any     │  ──▶  │ ░▒▓░▒▓░░▒▓ │   ──▶    │ ░▒▓░▒▓░░▒▓ │  ◀ every dot is
  │   image)   │       │ ▒▓░░▒▓░▒▓░ │          │ ▒▓░░▒▓░▒▓░ │    still there
  └────────────┘       └────────────┘          └────────────┘
                        dithered 3× fine        scans perfectly ✓
```

And because promises need proof, the app **scans every code back with a real
decoder** before it lets anyone print it.

---

## Start in 30 seconds

Pick the path that fits — no coding needed for the first two:

| # | Path | Who it is for | What to do |
|---|------|---------------|------------|
| 🌐 | **Use it online** | Everyone | Open the GitHub Pages link (shown on the right of the repo) |
| 📲 | **Install it** | Everyone | Open the Pages link once → use your browser's **"Install app"** — it then works with no internet at all |
| 📦 | **Run the app file** | Helpers | Download the latest **Release** zip, unzip it, then run `npx serve .` (or `python3 -m http.server`) in that folder and open the link it prints |
| 🐳 | **Run with Docker** | Helpers | `docker run -p 8080:8080 ghcr.io/run-apparel/stitchcode` → open `localhost:8080` |
| 🛠️ | **Build from source** | Curious makers | Follow the three commands below |

> 💡 **Why can't I just double-click `index.html`?** Modern web apps are built
> from many small files that browsers refuse to load straight from a folder for
> safety. A tiny local server (one command) or Docker fixes it — no coding needed.

```bash
# 1. get the code        (or download the green "Code" zip instead)
git clone https://github.com/RUN-APPAREL/stitchcode.git
cd stitchcode

# 2. install the parts   (Node.js 22+ needed — https://nodejs.org)
npm install

# 3. start the studio
npm run dev              # then open the link it prints (usually :3000)
```

> **On Windows without `make`?** Use the npm scripts directly — `npm run dev`,
> and `npm run build -- --base=./` for the portable folder.

> **Stuck?** The [Troubleshooting wiki page](https://github.com/RUN-APPAREL/stitchcode/wiki/Troubleshooting) fixes
> the five most common bumps, in pictures.

---

## What the studio can do

```mermaid
flowchart LR
  A["1 · Pick what<br/>it says"] --> B["2 · Make it<br/>yours"]
  B --> C["3 · Watch the<br/>live proof"]
  C --> D{"Real scanner<br/>says…"}
  D -- "✓ works" --> E["Save PNG · SVG<br/>· print sheet"]
  D -- "✗ oh no" --> F["'Fix it for me'<br/>rescues the settings"]
  F --> C

  style A fill:#eef2fb,stroke:#16336f,stroke-width:2px
  style B fill:#eaf6ee,stroke:#132a22,stroke-width:2px
  style C fill:#fff6f0,stroke:#c22e12,stroke-width:2px
  style E fill:#eaf6ee,stroke:#132a22,stroke-width:2px
  style F fill:#ffe9b8,stroke:#7a4a00,stroke-width:2px
```

| Feature | What it means in plain words |
|---|---|
| **7 ways to share (+ GS1 in Print Pro)** | Links, messages, Wi-Fi, contact cards, e-mail, texts, phone numbers — plus GS1 Digital Link hangtags in Print Pro |
| **Stitch a picture in** | A photo or logo becomes part of the code — from a tiny badge to 100% full-bleed, with live Reed-Solomon safety checks |
| **Three art styles** | Photo-soft (dither), comic-screen (halftone), or razor-crisp |
| **Transparent paper & compact SVG** | True hollow corners and merged vector `<path>` exports ready for Illustrator, Figma, or Inkscape |
| **Print Pro mode** | Flip on Print Pro for CTA frames, ISO/IEC 15415:2024 dot-gain ink compensation & A–F grading, exact-mm CMYK K-Only Vector PDF & EPS 3.0 (with `/BleedBox`, crop marks & 3 mm bleed), A4/Letter N-up gang sheets, and offline Batch CSV → ZIP |
| **Six colour themes** | Five crisp paper palettes plus **Charcoal & Coral** (OKLCH obsidian dark mode); choice is remembered on the device |
| **Paper & fabric previews** | See the code on paper, kraft, knit, cotton or nylon before printing |
| **Print-shop magnifier** | Hover or tap Magnify to inspect single dots, like a loupe |
| **Scan-safety report & ISO 15415 grade** | Border, contrast, colours, print size, density, and ISO/IEC 15415:2024 print grade (A–F) are checked live while typing |
| **Real decode test & Offline Print Verifier** | The app scans the code back itself using a bundled local WASM decoder and lets you verify a printed photo or live camera scan locally |
| **Print proof sheet** | Crop-marked, true-size sheet with a 2 cm minimum check |
| **Saved builds** | Encrypted IndexedDB history lives only on the device (with optional passphrase lock) |
| **Works 100% offline** | Zero outbound network calls; fonts, service worker, and WASM scanner all travel with the app |

---

## How a picture gets stitched in (the deep part)

This is the heart of the project. Two techniques, one rule: **the special
squares are never touched.**

```mermaid
sequenceDiagram
  autonumber
  participant U as The maker
  participant R as The rasteriser
  participant E as The renderer
  participant S as The scanner

  U->>R: drops a picture (any size, never cropped)
  R->>R: fits it, tunes light & pop, washes toward paper colour
  R->>R: dithers it 3× finer than the code's dots
  R->>E: hands over a tiny 0/1 map of the picture
  E->>E: paints the picture into the middle
  E->>E: repaints ALL the code's dots on top
  E->>S: the finished code
  S-->>U: "✓ It works — safe to print"
```

**What is protected, and why it matters:**

```
  ■ ■ ■ ■ ■ ■ ■  .  □ □ □ □ □  .  ■ ■ ■ ■ ■ ■ ■     ■ = corner square
  ■ □ □ □ □ □ ■  .  ■ □ ■ □ ■  .  ■ □ □ □ □ □ ■     □ = its light ring
  ■ □ ■ ■ ■ □ ■  .  □ ■ □ ■ □  .  ■ □ ■ ■ ■ □ ■     ▓ = timing line
  ■ □ ■ ■ ■ □ ■  .  ■ □ ■ □ ■  .  ■ □ ■ ■ ■ □ ■     ◉ = straighten dot
  ■ □ □ □ □ □ ■  .  □ ■ □ ■ □  .  ■ □ □ □ □ □ ■     · = your message
  ■ ■ ■ ■ ■ ■ ■  .  ■ □ ■ □ ■  .  ■ ■ ■ ■ ■ ■ ■
  .  .  .  .  .  .  .  .  .  .  .  .  .  .  .
  ▓ □ ▓ □ ▓ □ ▓ □ ▓ □ ▓ □ ▓ □ ▓ · · · · · ·
  .  .  .  .  .  .  .  .  .  .  .  .  .  .  .
  ■ ■ ■ ■ ■ ■ ■  .  ▓ □ ▓ □ ▓  .  ◉ ◉ ◉ ◉ ◉
  ■ □ □ □ □ □ ■  .  □ · · · ·  .  ◉ □ □ □ ◉
  ■ □ ■ ■ ■ □ ■  .  · · · · ·  .  ◉ □ ■ □ ◉
  ■ □ ■ ■ ■ □ ■  .  · · P · ·  .  ◉ □ □ □ ◉
  ■ □ □ □ □ □ ■  .  · · · · ·  .  ◉ ◉ ◉ ◉ ◉
  ■ ■ ■ ■ ■ ■ ■  .  ▓ □ ▓ ▓ ▓  .  ▓ □ ▓ □ ▓
```

| Part | Plain name | What happens to it when stitching |
|---|---|---|
| `■` corners | Corner squares | Untouched — cameras look for these first |
| `▓` lines | Counting lines | Untouched — they measure the grid |
| `◉` target | Straighten dot | Untouched — fixes bent or angled codes |
| `· · P · ·` | **Your picture** | Lives here — only plain message dots move |

> Cameras can't guess these special squares if they change, so the studio
> treats them like museum glass: look, don't touch. That is exactly why a
> stitched code still scans.

---

## The six golden scanning rules

The studio enforces these live — but they are worth knowing by heart:

| # | Rule | The picture version |
|---|------|---------------------|
| 1 | Leave a clear border (≥ 4 squares) | `▢▢▢▢▢▢▢▢▢▢`<br>`▢ ▓▓▓▓▓▓▓▓ ▢`<br>`▢ ▓▓▓▓▓▓▓▓ ▢`<br>`▢▢▢▢▢▢▢▢▢▢` |
| 2 | Dark code on light paper | ✅ `▓▓` on `░░` &nbsp;·&nbsp; ❌ `░░` on `▓▓` |
| 3 | Print at least 2 cm wide | `▓▓▓▓▓▓▓▓` ≈ a thumb tip |
| 4 | Turn safety up for print | Level H survives sticky fingers |
| 5 | Always test the real print | Two phones, one dim room |
| 6 | Keep it short | Fewer characters = larger, stronger squares |

The full, illustrated guide lives in
**[docs/SCAN_SAFETY.md](./docs/SCAN_SAFETY.md)**.

---

## The six themes

One click re-skins the whole studio (with automatic dark-mode detection). The choice is remembered on the device.

| Theme | Paper | Ink | Signal | Swatch |
|---|---|---|---|---|
| **Comelea Alpine** *(default)* | `#F0EEDF` | `#1C1C1A` | `#FE492A` | 🟥⬛🟨 |
| **Teal Wave & Lagoon** | `#D9FAF4` | `#0F2A2A` | `#00BFA6` | 🟩⬛⬜ |
| **Fresh Mint & Pine Shadow** | `#DFF8EB` | `#132A22` | `#19C37D` | 🟩⬛⬜ |
| **Spring Chartreuse** | `#F6F7ED` | `#001F3F` | `#DBE64C` | 🟨🟦⬜ |
| **Midnight Cinnabar** | `#FAF5F5` | `#191815` | `#F04C2E` | 🟥⬛⬜ |
| **Charcoal & Coral** *(OKLCH dark)* | `#141519` | `#F2F1E8` | `#FF6347` | ⬛🟧⬜ |

Theme builders: the full token map is in **[docs/THEMING.md](./docs/THEMING.md)**.

---

## Project map

```
stitchcode/
├── index.html              ← the front door
├── src/
│   ├── App.tsx             ← glue: pages, history, themes
│   ├── main.tsx            ← lights on (fonts bundled locally)
│   ├── index.css           ← the five theme wardrobes
│   ├── components/         ← the visible parts
│   │   ├── ContentForms    ← "what it says" (+ GS1 Digital Link in Print Pro)
│   │   ├── StylePanel      ← "make it yours", stitching, frames & dot gain
│   │   ├── PreviewPanel    ← live proof, scan report, PNG/SVG/PDF exports
│   │   ├── BatchPanel      ← offline Batch CSV/TSV → ZIP workspace
│   │   ├── Sections        ← tips, anatomy lesson, questions
│   │   └── ui              ← buttons, toasts, tooltips
│   └── lib/                ← the clever bits (all offline)
│       ├── qr              ← encoder + compact SVG / Canvas stitch & inlay renderers
│       ├── pdf             ← zero-dependency exact-mm vector PDF 1.4 writer
│       ├── batch           ← offline CSV/TSV parser & fflate ZIP generator
│       ├── useLogoGrid     ← picture → 0/1 map + RS-block safety gate
│       ├── decode          ← local bundled ZXing-WASM / BarcodeDetector scanner
│       ├── payloads        ← the 7 ways to share + GS1 Digital Link 1.6/1.7
│       ├── themes          ← the five wardrobes
│       └── sample          ← the bundled sample picture
├── e2e/                    ← Playwright offline, CSP & local-WASM E2E tests
├── docs/                   ← illustrated guides
│   └── assets/banner.svg   ← the banner (also the social-preview image)
├── wiki/                   ← wiki pages (make wiki-init publishes them)
├── scripts/                ← helpers (init-wiki.sh)
├── public/                 ← offline bits: service worker, manifest, icon
├── Makefile                ← one-command helpers (dev · check · release…)
└── .github/                ← robots: CI, Pages, releases, Docker
```

## Why it is safe

```mermaid
flowchart LR
  subgraph your_device["Your device — everything happens here"]
    A[typing] --> B[encoding] --> C[scanning back] --> D[saving]
  end
  subgraph internet["The internet"]
    Z(("nothing<br/>sent ✗"))
  end
  A -.->|"0 requests"| Z

  style Z fill:#fff0f0,stroke:#c22e12,stroke-width:2px
```

- **No account, no tracker, no analytics.** Fonts and the scanner are bundled
  inside the app.
- **Saved history** lives only on your device in encrypted IndexedDB (with an optional passphrase lock); theme and Studio/Print Pro preferences stay in localStorage.
- Found something scary? The [security policy](./SECURITY.md) explains the
  private way to report it.

---

## For makers

| Want to… | Go here |
|---|---|
| Help improve the studio | [CONTRIBUTING.md](./CONTRIBUTING.md) |
| Understand every part | [docs/HOW_IT_WORKS.md](./docs/HOW_IT_WORKS.md) |
| Host it yourself | [docs/SELF_HOSTING.md](./docs/SELF_HOSTING.md) |
| Ship it to production | [docs/PRODUCTION_CHECKLIST.md](./docs/PRODUCTION_CHECKLIST.md) |
| Read the wiki | [the wiki](https://github.com/RUN-APPAREL/stitchcode/wiki) |
| See what changed when | [CHANGELOG.md](./CHANGELOG.md) |

The robots already know what to do: pushing to `main` runs lint, typecheck,
unit tests, Playwright offline/CSP E2E tests, publishes the Pages site, and
tagging `v1.4.0` builds a Release **and** a Docker image.

---

## Licence

Shared under the [MIT licence](./LICENSE) — take it, learn from it, make it
yours. Built with React, Vite and Tailwind, and a lot of care.

<div align="center">

**Made for curious people of every age. If it scans, ship it. ✓**

</div>
