/**
 * Bundled 100% offline full-color SVG icon gallery for Color badge mode.
 *
 * Every icon carries explicit `width="128" height="128"` alongside `viewBox`
 * so Safari and every other browser report real intrinsic dimensions during
 * canvas/PDF rasterization. Zero remote URLs or external assets are referenced.
 */

export interface GalleryIcon {
  id: string;
  label: string;
  dataUrl: string;
}

/** Number of icons displayed in the always-visible Quick icons strip. */
export const QUICK_ICON_COUNT = 6;

function svgDataUrl(inner: string): string {
  const markup =
    `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">` +
    inner +
    `</svg>`;
  return "data:image/svg+xml," + encodeURIComponent(markup);
}

function tile(fill: string, inner: string): string {
  return svgDataUrl(`<rect width="128" height="128" rx="28" fill="${fill}"/>${inner}`);
}

export const ICON_GALLERY: readonly GalleryIcon[] = [
  /* ── 6 Quick icons (shown inline in the Quick icons strip) ── */
  {
    id: "link",
    label: "Link",
    dataUrl: tile(
      "#2563eb",
      `<g fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round" stroke-linejoin="round">` +
        `<path d="M54 74a22 22 0 0 0 31.1 0l12-12a22 22 0 0 0-31.1-31.1l-6.9 6.9"/>` +
        `<path d="M74 54a22 22 0 0 0-31.1 0l-12 12a22 22 0 0 0 31.1 31.1l6.9-6.9"/>` +
        `</g>`,
    ),
  },
  {
    id: "wifi",
    label: "Wi-Fi",
    dataUrl: tile(
      "#0ea5e9",
      `<g fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round">` +
        `<path d="M24 52a56 56 0 0 1 80 0"/>` +
        `<path d="M38 68a36 36 0 0 1 52 0"/>` +
        `<path d="M52 84a17 17 0 0 1 24 0"/>` +
        `</g><circle cx="64" cy="99" r="7" fill="#fff"/>`,
    ),
  },
  {
    id: "email",
    label: "Email",
    dataUrl: tile(
      "#f59e0b",
      `<rect x="24" y="34" width="80" height="60" rx="10" fill="none" stroke="#fff" stroke-width="9"/>` +
        `<path d="M28 40l36 28 36-28" fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>`,
    ),
  },
  {
    id: "instagram",
    label: "Instagram",
    dataUrl: svgDataUrl(
      `<defs><linearGradient id="ig" x1="0" y1="1" x2="1" y2="0">` +
        `<stop offset="0%" stop-color="#feda75"/>` +
        `<stop offset="35%" stop-color="#fa7e1e"/>` +
        `<stop offset="65%" stop-color="#d62976"/>` +
        `<stop offset="100%" stop-color="#4f5bd5"/>` +
        `</linearGradient></defs>` +
        `<rect width="128" height="128" rx="28" fill="url(#ig)"/>` +
        `<rect x="26" y="26" width="76" height="76" rx="21" fill="none" stroke="#fff" stroke-width="9"/>` +
        `<circle cx="64" cy="64" r="18" fill="none" stroke="#fff" stroke-width="9"/>` +
        `<circle cx="86" cy="42" r="5.5" fill="#fff"/>`,
    ),
  },
  {
    id: "linkedin",
    label: "LinkedIn",
    dataUrl: tile(
      "#0a66c2",
      `<circle cx="38" cy="38" r="9" fill="#fff"/>` +
        `<rect x="30" y="54" width="16" height="44" rx="3" fill="#fff"/>` +
        `<path d="M58 54h15v6.5c2.6-4.4 7.7-7.8 14.5-7.8 12.2 0 18.5 7.7 18.5 20.6V98H90V76.5c0-6.4-2.8-10.5-8.5-10.5-5.3 0-8.5 3.7-8.5 10.5V98H58V54z" fill="#fff"/>`,
    ),
  },
  {
    id: "phone",
    label: "Phone",
    dataUrl: tile(
      "#16a34a",
      `<path d="M95 83.5v11a8 8 0 0 1-8.7 8 78.6 78.6 0 0 1-34.2-12.2 77 77 0 0 1-23.8-23.8 78.6 78.6 0 0 1-12.2-34.4 8 8 0 0 1 8-8.7h11a8 8 0 0 1 8 6.9c.5 3.8 1.5 7.5 2.8 11.1a8 8 0 0 1-1.8 8.4l-4.7 4.7a63.5 63.5 0 0 0 23.8 23.8l4.7-4.7a8 8 0 0 1 8.4-1.8c3.6 1.3 7.3 2.3 11.1 2.8a8 8 0 0 1 7.6 8.9z" fill="none" stroke="#fff" stroke-width="8.5" stroke-linecap="round" stroke-linejoin="round" transform="translate(8 2) scale(0.92)"/>`,
    ),
  },

  /* ── 14 Additional social & utility icons (expandable gallery) ── */
  {
    id: "youtube",
    label: "YouTube",
    dataUrl: tile(
      "#dc2626",
      `<rect x="20" y="34" width="88" height="60" rx="16" fill="#fff"/>` +
        `<polygon points="55,48 55,80 82,64" fill="#dc2626"/>`,
    ),
  },
  {
    id: "x-social",
    label: "X",
    dataUrl: tile(
      "#18181b",
      `<path d="M30 28h17l20 27 23-27h10L72 60l28 40H83L61 70 36 100H26l30-35L30 28zm12 7l43 58h8L50 35h-8z" fill="#fff"/>`,
    ),
  },
  {
    id: "github",
    label: "GitHub",
    dataUrl: tile(
      "#24292f",
      `<circle cx="44" cy="36" r="9" fill="none" stroke="#fff" stroke-width="8"/>` +
        `<circle cx="44" cy="92" r="9" fill="none" stroke="#fff" stroke-width="8"/>` +
        `<circle cx="84" cy="54" r="9" fill="none" stroke="#fff" stroke-width="8"/>` +
        `<path d="M44 45v38M84 63c0 14-10 20-31 20" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round"/>`,
    ),
  },
  {
    id: "whatsapp",
    label: "WhatsApp",
    dataUrl: tile(
      "#22c55e",
      `<path d="M64 24a38 38 0 0 0-32.7 57.4L26 102l21.3-5.4A38 38 0 1 0 64 24z" fill="none" stroke="#fff" stroke-width="8.5" stroke-linejoin="round"/>` +
        `<path d="M51 48c-2 0-4 2-4 5 0 9 11 22 22 26 4 1.5 7 0 9-2.5l2-3-7-5-3.5 3.5c-4-2-9-7-11-11l3.5-3.5-5-7-6-2.5z" fill="#fff"/>`,
    ),
  },
  {
    id: "tiktok",
    label: "TikTok",
    dataUrl: tile(
      "#111827",
      `<path d="M74 30v46a18 18 0 1 1-12-17v10a8 8 0 1 0 4 7V30h8c2 10 10 18 20 20v10c-8-1-15-5-20-11z" fill="#25f4ee" transform="translate(-3 -3)"/>` +
        `<path d="M74 30v46a18 18 0 1 1-12-17v10a8 8 0 1 0 4 7V30h8c2 10 10 18 20 20v10c-8-1-15-5-20-11z" fill="#fe2c55" transform="translate(3 3)"/>` +
        `<path d="M74 30v46a18 18 0 1 1-12-17v10a8 8 0 1 0 4 7V30h8c2 10 10 18 20 20v10c-8-1-15-5-20-11z" fill="#fff"/>`,
    ),
  },
  {
    id: "spotify",
    label: "Spotify",
    dataUrl: tile(
      "#1db954",
      `<g fill="none" stroke="#fff" stroke-linecap="round">` +
        `<path d="M30 48c22-7 48-5 68 6" stroke-width="9.5"/>` +
        `<path d="M36 67c18-5 39-4 56 5" stroke-width="8.5"/>` +
        `<path d="M42 85c14-4 30-3 44 4" stroke-width="7.5"/>` +
        `</g>`,
    ),
  },
  {
    id: "location",
    label: "Location",
    dataUrl: tile(
      "#ef4444",
      `<path d="M64 24c-17.7 0-32 14-32 31.5C32 78 64 104 64 104s32-26 32-48.5C96 38 81.7 24 64 24z" fill="none" stroke="#fff" stroke-width="9" stroke-linejoin="round"/>` +
        `<circle cx="64" cy="55" r="11" fill="#fff"/>`,
    ),
  },
  {
    id: "calendar",
    label: "Event",
    dataUrl: tile(
      "#7c3aed",
      `<rect x="26" y="34" width="76" height="66" rx="12" fill="none" stroke="#fff" stroke-width="8.5"/>` +
        `<path d="M26 54h76M46 24v16M82 24v16" stroke="#fff" stroke-width="8.5" stroke-linecap="round"/>` +
        `<rect x="44" y="68" width="14" height="14" rx="3" fill="#fff"/>` +
        `<rect x="70" y="68" width="14" height="14" rx="3" fill="#fff"/>`,
    ),
  },
  {
    id: "shop",
    label: "Shop",
    dataUrl: tile(
      "#ea580c",
      `<path d="M32 48h64l-6 50H38l-6-50z" fill="none" stroke="#fff" stroke-width="8.5" stroke-linejoin="round"/>` +
        `<path d="M48 48V38a16 16 0 0 1 32 0v10" fill="none" stroke="#fff" stroke-width="8.5" stroke-linecap="round"/>`,
    ),
  },
  {
    id: "menu",
    label: "Menu",
    dataUrl: tile(
      "#d97706",
      `<path d="M44 28v30M36 28v22a8 8 0 0 0 16 0V28M44 58v42" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<path d="M84 28v72M84 28c10 0 14 14 14 28H84" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>`,
    ),
  },
  {
    id: "payment",
    label: "Payment",
    dataUrl: tile(
      "#0f766e",
      `<rect x="22" y="36" width="84" height="56" rx="10" fill="none" stroke="#fff" stroke-width="8.5"/>` +
        `<path d="M22 54h84" stroke="#fff" stroke-width="9"/>` +
        `<rect x="34" y="68" width="22" height="10" rx="3" fill="#fff"/>`,
    ),
  },
  {
    id: "contact",
    label: "Contact",
    dataUrl: tile(
      "#4f46e5",
      `<circle cx="64" cy="46" r="16" fill="none" stroke="#fff" stroke-width="8.5"/>` +
        `<path d="M32 96c2-16 15-26 32-26s30 10 32 26" fill="none" stroke="#fff" stroke-width="8.5" stroke-linecap="round"/>`,
    ),
  },
  {
    id: "music",
    label: "Music",
    dataUrl: tile(
      "#db2777",
      `<path d="M52 86V38l42-8v48" fill="none" stroke="#fff" stroke-width="8.5" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<circle cx="42" cy="86" r="11" fill="#fff"/>` +
        `<circle cx="84" cy="78" r="11" fill="#fff"/>`,
    ),
  },
  {
    id: "star",
    label: "Promo",
    dataUrl: tile(
      "#eab308",
      `<polygon points="64,24 76,49 103,53 83,72 88,99 64,86 40,99 45,72 25,53 52,49" fill="#fff" stroke="#fff" stroke-width="4" stroke-linejoin="round"/>`,
    ),
  },
];
