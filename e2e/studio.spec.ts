import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const ALLOWED_ORIGINS = new Set(["http://localhost:4173", "http://127.0.0.1:4173"]);

function attachTelemetryGuards(page: Page) {
  const outbound: string[] = [];
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  page.on("request", (req) => {
    const url = req.url();
    if (url.startsWith("data:") || url.startsWith("blob:") || url.startsWith("about:")) {
      return;
    }
    try {
      const origin = new URL(url).origin;
      if (!ALLOWED_ORIGINS.has(origin)) {
        outbound.push(url);
      }
    } catch {
      outbound.push(url);
    }
  });

  page.on("console", (msg) => {
    const text = msg.text();
    if (msg.type() === "error" || /Content Security Policy|Refused to/i.test(text)) {
      consoleErrors.push(`[${msg.type()}] ${text}`);
    }
  });

  page.on("pageerror", (err) => {
    pageErrors.push(err.message);
  });

  return { outbound, consoleErrors, pageErrors };
}

test.describe("StitchCode Studio E2E", () => {
  test("zero outbound network requests and zero CSP/console errors on default Studio", async ({
    page,
  }) => {
    const guards = attachTelemetryGuards(page);

    await page.goto("/");

    // Default progressive disclosure posture: Studio mode hides Print Pro controls
    await expect(page.getByRole("radio", { name: "Studio", exact: true })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(page.getByRole("tab", { name: /GS1/i })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Save PDF/i })).toHaveCount(0);

    // Real decode check succeeds on default code
    await expect(page.getByText(/It works!/i)).toBeVisible({ timeout: 15_000 });

    expect(guards.outbound).toEqual([]);
    expect(guards.consoleErrors).toEqual([]);
    expect(guards.pageErrors).toEqual([]);
  });

  test("decodes with local bundled zxing_reader.wasm under strict CSP when BarcodeDetector is absent", async ({
    page,
  }) => {
    const guards = attachTelemetryGuards(page);
    const wasmResponses: Array<{ url: string; status: number }> = [];

    page.on("response", (res) => {
      if (/zxing_reader.*\.wasm$/i.test(res.url())) {
        wasmResponses.push({ url: res.url(), status: res.status() });
      }
    });

    await page.addInitScript(() => {
      delete (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector;
    });

    await page.goto("/");
    await expect(page.getByText(/It works!/i)).toBeVisible({ timeout: 15_000 });

    // Edit the URL so the local ZXing WASM path actually re-decodes a fresh QR matrix
    const linkInput = page.getByPlaceholder("your-site.com");
    await linkInput.fill("https://example.com/local-wasm-csp-check");
    await expect(page.getByText(/It works!/i)).toBeVisible({ timeout: 15_000 });

    expect(wasmResponses.length).toBeGreaterThan(0);
    expect(wasmResponses.every((r) => r.status === 200 && r.url.startsWith("http://localhost:4173/"))).toBe(
      true,
    );
    expect(guards.outbound).toEqual([]);
    expect(guards.consoleErrors).toEqual([]);
    expect(guards.pageErrors).toEqual([]);
  });

  test("reloads and decodes completely offline via precached Service Worker", async ({
    context,
    page,
  }) => {
    const guards = attachTelemetryGuards(page);

    await page.addInitScript(() => {
      delete (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector;
    });

    await page.goto("/");
    await expect(page.getByText(/It works!/i)).toBeVisible({ timeout: 15_000 });

    // Wait for SW registration, activation, and active control over this client
    await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) {
        await new Promise<void>((resolve) => {
          navigator.serviceWorker.addEventListener("controllerchange", () => resolve(), {
            once: true,
          });
          setTimeout(resolve, 3000);
        });
      }
      return Boolean(reg.active);
    });

    // Reload once online if needed so the SW controls navigation cleanly
    const controlled = await page.evaluate(() => Boolean(navigator.serviceWorker.controller));
    if (!controlled) {
      await page.reload({ waitUntil: "networkidle" });
    }

    // Cut the network and verify full reload + fresh QR decode works 100% offline
    await context.setOffline(true);
    try {
      await page.reload({ waitUntil: "domcontentloaded" });
      expect(await page.evaluate(() => navigator.onLine)).toBe(false);

      const linkInput = page.getByPlaceholder("your-site.com");
      await expect(linkInput).toBeVisible({ timeout: 10_000 });
      await linkInput.fill("https://example.com/offline-sw-verified");
      await expect(page.getByText(/It works!/i)).toBeVisible({ timeout: 15_000 });
    } finally {
      await context.setOffline(false);
    }

    expect(guards.outbound).toEqual([]);
    expect(guards.consoleErrors).toEqual([]);
    expect(guards.pageErrors).toEqual([]);
  });

  test("Print Pro end-to-end: GS1 Digital Link, transparent bg, CTA frame, Vector PDF & Batch CSV ZIP", async ({
    page,
  }) => {
    const guards = attachTelemetryGuards(page);

    await page.goto("/");

    // Unlock Print Pro mode
    await page.getByRole("radio", { name: "Print Pro", exact: true }).click();
    await expect(page.getByRole("tab", { name: /GS1/i })).toBeVisible();

    // Load GS1 Garment hangtag starter and verify canonical Digital Link URI + scan check
    await page.getByRole("tab", { name: /GS1/i }).click();
    await page.getByRole("button", { name: /Garment hangtag/i }).click();
    await expect(
      page.getByText("https://id.example.com/01/09506000134352/22/AW26/10/LOT42/21/SN0001"),
    ).toBeVisible();
    await expect(page.getByText(/It works!/i)).toBeVisible({ timeout: 15_000 });

    // Enable transparent paper + Bottom CTA frame and confirm code still scans
    await page.getByRole("checkbox", { name: /Transparent paper/i }).check();
    await page.getByRole("radio", { name: "Bottom", exact: true }).click();
    await expect(page.getByLabel("Frame caption text")).toBeVisible();
    await expect(page.getByText(/It works!/i)).toBeVisible({ timeout: 15_000 });

    // Trigger Save PDF and verify exact %PDF-1.4 binary header & structure
    const [pdfDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: /Save PDF/i }).click(),
    ]);
    expect(pdfDownload.suggestedFilename()).toMatch(/\.pdf$/i);
    const pdfPath = await pdfDownload.path();
    expect(pdfPath).toBeTruthy();
    const pdfText = readFileSync(pdfPath!).toString("latin1");
    expect(pdfText.startsWith("%PDF-1.4\n")).toBe(true);
    expect(pdfText).toContain("/MediaBox");
    expect(pdfText).toContain("/TrimBox");
    expect(pdfText).toContain("%%EOF");

    // Switch to Batch CSV workspace, load 3-row demo, build ZIP, assert PK header
    await page.getByRole("radio", { name: "Batch CSV", exact: true }).click();
    await page.getByRole("button", { name: /Load 3-row demo/i }).click();
    await expect(page.getByText(/3 rows ready/i)).toBeVisible();

    const [zipDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: /Build & download ZIP/i }).click(),
    ]);
    expect(zipDownload.suggestedFilename()).toMatch(/\.zip$/i);
    const zipPath = await zipDownload.path();
    expect(zipPath).toBeTruthy();
    const zipBytes = readFileSync(zipPath!);
    // ZIP local file header magic: PK\x03\x04
    expect(zipBytes[0]).toBe(0x50);
    expect(zipBytes[1]).toBe(0x4b);
    expect(zipBytes[2]).toBe(0x03);
    expect(zipBytes[3]).toBe(0x04);
    await expect(page.getByText(/3 of 3 generated/i)).toBeVisible();

    expect(guards.outbound).toEqual([]);
    expect(guards.consoleErrors).toEqual([]);
    expect(guards.pageErrors).toEqual([]);
  });

  test("uses GPU-composited animations without top/boxShadow keyframes, positions loupe with translate3d, and switches Single/Batch without .reveal remounts", async ({
    page,
  }) => {
    const guards = attachTelemetryGuards(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");
    await expect(page.getByText(/It works!/i)).toBeVisible({ timeout: 15_000 });

    // Audit all active Web Animations: none should animate non-composited top or boxShadow
    const animatedProps = await page.evaluate(() => {
      const results: Array<{ name: string; props: string[] }> = [];
      for (const anim of document.getAnimations()) {
        const effect = anim.effect as KeyframeEffect | null;
        if (!effect || typeof effect.getKeyframes !== "function") continue;
        const propSet = new Set<string>();
        for (const kf of effect.getKeyframes()) {
          for (const key of Object.keys(kf)) {
            if (key !== "offset" && key !== "computedOffset" && key !== "easing" && key !== "composite") {
              propSet.add(key);
            }
          }
        }
        const name = (anim as CSSAnimation).animationName || "js-animation";
        results.push({ name, props: Array.from(propSet) });
      }
      return results;
    });

    expect(animatedProps.length).toBeGreaterThan(0);
    for (const anim of animatedProps) {
      expect(anim.props, `Animation "${anim.name}" should not drive top`).not.toContain("top");
      expect(anim.props, `Animation "${anim.name}" should not drive boxShadow`).not.toContain("boxShadow");
    }

    // Activate loupe and confirm translate3d positioning without inline left/top
    await page.getByRole("button", { name: /Magnify QR code/i }).click();
    const lens = page.getByTestId("qr-loupe-lens");
    await expect(lens).toBeVisible();
    const loupeStyles = await lens.evaluate((el) => {
      const inner = el.querySelector(".qr-live") as HTMLElement | null;
      return {
        outerTransform: (el as HTMLElement).style.transform,
        outerLeft: (el as HTMLElement).style.left,
        outerTop: (el as HTMLElement).style.top,
        innerTransform: inner?.style.transform ?? "",
        innerLeft: inner?.style.left ?? "",
        innerTop: inner?.style.top ?? "",
      };
    });
    expect(loupeStyles.outerTransform).toMatch(/^translate3d\(/);
    expect(loupeStyles.outerLeft).toBe("");
    expect(loupeStyles.outerTop).toBe("");
    expect(loupeStyles.innerTransform).toMatch(/^translate3d\(/);
    expect(loupeStyles.innerLeft).toBe("");
    expect(loupeStyles.innerTop).toBe("");

    // Switch between Single code and Batch CSV without .reveal remounts
    await page.getByRole("radio", { name: "Print Pro", exact: true }).click();
    await page.getByRole("radio", { name: "Batch CSV", exact: true }).click();
    await expect(page.getByRole("button", { name: /Load 3-row demo/i })).toBeVisible();
    await expect(page.locator("#studio > .space-y-6 .reveal")).toHaveCount(0);

    await page.getByRole("radio", { name: "Single code", exact: true }).click();
    await expect(page.getByPlaceholder("your-site.com")).toBeVisible();
    await expect(page.locator("#studio > .space-y-6 .reveal")).toHaveCount(0);

    expect(guards.outbound).toEqual([]);
    expect(guards.consoleErrors).toEqual([]);
    expect(guards.pageErrors).toEqual([]);
  });

  test("hides .scan-sweep::after and .pulse-dot::after and suppresses hover transforms under reduced motion", async ({
    page,
  }) => {
    const guards = attachTelemetryGuards(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");
    await expect(page.getByText(/It works!/i)).toBeVisible({ timeout: 15_000 });

    const pseudoStyles = await page.evaluate(() => {
      const sweep = document.querySelector(".scan-sweep");
      const dot = document.querySelector(".pulse-dot");
      const sweepAfter = sweep ? getComputedStyle(sweep, "::after") : null;
      const dotAfter = dot ? getComputedStyle(dot, "::after") : null;
      return {
        sweepDisplay: sweepAfter?.display ?? null,
        sweepOpacity: sweepAfter?.opacity ?? null,
        dotDisplay: dotAfter?.display ?? null,
        dotOpacity: dotAfter?.opacity ?? null,
      };
    });

    expect(pseudoStyles.sweepDisplay).toBe("none");
    expect(pseudoStyles.sweepOpacity).toBe("0");
    expect(pseudoStyles.dotDisplay).toBe("none");
    expect(pseudoStyles.dotOpacity).toBe("0");

    // Hovering Pill and header theme swatch buttons should not apply a transform under reduced motion
    const openStudioBtn = page.getByRole("button", { name: /Open the studio/i });
    await openStudioBtn.hover();
    expect(await openStudioBtn.evaluate((el) => getComputedStyle(el).transform)).toBe("none");

    const randomThemeBtn = page.getByRole("button", { name: "Random theme" });
    await randomThemeBtn.hover();
    expect(await randomThemeBtn.evaluate((el) => getComputedStyle(el).transform)).toBe("none");

    expect(guards.outbound).toEqual([]);
    expect(guards.consoleErrors).toEqual([]);
    expect(guards.pageErrors).toEqual([]);
  });

  test("maintains WCAG AA contrast (>= 4.5:1) on the footer tagline across all themes including mint", async ({
    page,
  }) => {
    const guards = attachTelemetryGuards(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");
    await expect(page.getByText(/It works!/i)).toBeVisible({ timeout: 15_000 });

    const measureFooterTaglineContrast = async () =>
      page.evaluate(() => {
        const footer = document.querySelector("footer");
        if (!footer) throw new Error("Missing <footer> element");
        const tagline = Array.from(footer.querySelectorAll("span")).find(
          (el) => el.textContent?.trim().toLowerCase() === "built local-first",
        );
        if (!tagline) throw new Error("Missing footer tagline element");

        const bgColor = getComputedStyle(footer).backgroundColor;
        const fgColor = getComputedStyle(tagline).color;

        // Use a 1x1 canvas so the browser natively resolves color-mix/oklab and alpha-composites fg over bg
        const canvas = document.createElement("canvas");
        canvas.width = 1;
        canvas.height = 1;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Could not acquire 2d canvas context");

        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, 1, 1);
        const [bgR, bgG, bgB] = ctx.getImageData(0, 0, 1, 1).data;

        ctx.fillStyle = fgColor;
        ctx.fillRect(0, 0, 1, 1);
        const [fgR, fgG, fgB] = ctx.getImageData(0, 0, 1, 1).data;

        const relLuminance = (r: number, g: number, b: number) => {
          const toLinear = (c: number) => {
            const s = c / 255;
            return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
          };
          return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
        };

        const l1 = relLuminance(fgR, fgG, fgB);
        const l2 = relLuminance(bgR, bgG, bgB);
        const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);

        return {
          classList: Array.from(tagline.classList),
          ratio,
        };
      });

    const themes = ["mint", "alpine", "teal", "chartreuse", "cinnabar", "charcoal"] as const;
    for (const theme of themes) {
      await page.evaluate((t) => {
        document.documentElement.dataset.theme = t;
      }, theme);
      const { classList, ratio } = await measureFooterTaglineContrast();
      expect(classList, `Theme "${theme}" should not use text-bg/50`).not.toContain("text-bg/50");
      expect(classList, `Theme "${theme}" should use text-bg/70`).toContain("text-bg/70");
      expect(ratio, `Theme "${theme}" footer tagline contrast ratio`).toBeGreaterThanOrEqual(4.5);
    }

    // Confirm footer tagline contrast also holds in Print Pro -> Batch CSV view under mint
    await page.evaluate(() => {
      document.documentElement.dataset.theme = "mint";
    });
    await page.getByRole("radio", { name: "Print Pro", exact: true }).click();
    await page.getByRole("radio", { name: "Batch CSV", exact: true }).click();
    await page.getByRole("button", { name: /Load 3-row demo/i }).click();
    await expect(page.getByText(/3 rows ready/i)).toBeVisible();

    const batchResult = await measureFooterTaglineContrast();
    expect(batchResult.classList).not.toContain("text-bg/50");
    expect(batchResult.ratio).toBeGreaterThanOrEqual(4.5);

    expect(guards.outbound).toEqual([]);
    expect(guards.consoleErrors).toEqual([]);
    expect(guards.pageErrors).toEqual([]);
  });
});
