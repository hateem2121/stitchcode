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
    const tipsBtn = page.getByRole("button", { name: /See the tips/i });
    await tipsBtn.hover();
    expect(await tipsBtn.evaluate((el) => getComputedStyle(el).transform)).toBe("none");

    const randomThemeBtn = page.getByRole("button", { name: "Random theme" });
    await randomThemeBtn.hover();
    expect(await randomThemeBtn.evaluate((el) => getComputedStyle(el).transform)).toBe("none");

    expect(guards.outbound).toEqual([]);
    expect(guards.consoleErrors).toEqual([]);
    expect(guards.pageErrors).toEqual([]);
  });

  test("restores keyboard focus to Print it (QR code) trigger after closing PrintSheet via Escape and Close", async ({
    page,
  }) => {
    const guards = attachTelemetryGuards(page);
    await page.goto("/");
    await expect(page.getByText(/It works!/i)).toBeVisible({ timeout: 15_000 });

    const printBtn = page.getByRole("button", { name: "Print it (QR code)" });
    await expect(printBtn).toHaveAttribute("aria-haspopup", "dialog");
    await expect(printBtn).toHaveAttribute("aria-expanded", "false");

    // Open PrintSheet and close via Escape
    await printBtn.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(page.locator('button[aria-label="Print it (QR code)"]')).toHaveAttribute(
      "aria-expanded",
      "true",
    );

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(printBtn).toHaveAttribute("aria-expanded", "false");
    await expect(printBtn).toBeFocused();

    // Reopen PrintSheet and close via Close button
    await printBtn.click();
    await expect(dialog).toBeVisible();

    await page.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toBeHidden();
    await expect(printBtn).toBeFocused();

    expect(guards.outbound).toEqual([]);
    expect(guards.consoleErrors).toEqual([]);
    expect(guards.pageErrors).toEqual([]);
  });

  test("aligns Anatomy overlay wrapper and all 7 hotspots with the QR code across responsive viewports", async ({
    page,
  }) => {
    const guards = attachTelemetryGuards(page);
    const viewports = [
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1023, height: 768 },
    ];

    await page.goto("/");
    await expect(page.getByText(/It works!/i)).toBeVisible({ timeout: 15_000 });

    const anatomySection = page.locator("#anatomy");
    const overlayWrapper = anatomySection.locator(".qr-live.relative");
    const hotspots = overlayWrapper.locator("button[aria-label]");

    for (const viewport of viewports) {
      await page.setViewportSize(viewport);
      await anatomySection.scrollIntoViewIfNeeded();
      await expect(overlayWrapper).toBeVisible();
      await expect(hotspots).toHaveCount(7);

      const metrics = await overlayWrapper.evaluate((wrapper) => {
        const frame = wrapper.firstElementChild as HTMLElement | null;
        const svg = wrapper.querySelector("svg");
        const buttons = Array.from(wrapper.querySelectorAll<HTMLButtonElement>("button[aria-label]"));
        if (!frame || !svg) return null;

        const wRect = wrapper.getBoundingClientRect();
        const fRect = frame.getBoundingClientRect();
        const sRect = svg.getBoundingClientRect();

        return {
          wrapper: { x: wRect.x, y: wRect.y, width: wRect.width, height: wRect.height },
          frame: { x: fRect.x, y: fRect.y, width: fRect.width, height: fRect.height },
          svg: { x: sRect.x, y: sRect.y, width: sRect.width, height: sRect.height },
          hotspots: buttons.map((btn) => {
            const r = btn.getBoundingClientRect();
            return {
              label: btn.getAttribute("aria-label") ?? "",
              centerX: r.x + r.width / 2,
              centerY: r.y + r.height / 2,
            };
          }),
        };
      });

      expect(metrics, `metrics at ${viewport.width}x${viewport.height}`).not.toBeNull();
      expect(metrics!.hotspots).toHaveLength(7);

      // Overlay wrapper and QR frame share the exact width and horizontal position
      expect(Math.abs(metrics!.wrapper.width - metrics!.frame.width)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(metrics!.wrapper.x - metrics!.frame.x)).toBeLessThanOrEqual(0.5);

      // SVG fills the frame (1px border per side) and shares the horizontal center
      expect(Math.abs(metrics!.wrapper.width - metrics!.svg.width)).toBeLessThanOrEqual(2.5);
      const wrapperCenterX = metrics!.wrapper.x + metrics!.wrapper.width / 2;
      const svgCenterX = metrics!.svg.x + metrics!.svg.width / 2;
      expect(Math.abs(wrapperCenterX - svgCenterX)).toBeLessThanOrEqual(1);

      // Every hotspot dot center lies inside the rendered QR SVG bounds
      for (const dot of metrics!.hotspots) {
        expect(dot.centerX, `${dot.label} X at ${viewport.width}x${viewport.height}`).toBeGreaterThanOrEqual(
          metrics!.svg.x,
        );
        expect(dot.centerX, `${dot.label} X at ${viewport.width}x${viewport.height}`).toBeLessThanOrEqual(
          metrics!.svg.x + metrics!.svg.width,
        );
        expect(dot.centerY, `${dot.label} Y at ${viewport.width}x${viewport.height}`).toBeGreaterThanOrEqual(
          metrics!.svg.y,
        );
        expect(dot.centerY, `${dot.label} Y at ${viewport.width}x${viewport.height}`).toBeLessThanOrEqual(
          metrics!.svg.y + metrics!.svg.height,
        );
      }
    }

    expect(guards.outbound).toEqual([]);
    expect(guards.consoleErrors).toEqual([]);
    expect(guards.pageErrors).toEqual([]);
  });

  test("keeps live QR unclipped across 1280x720, 1280x800, and 1440x900 in Studio and Print Pro, with compact Print Vector popover, scroll cue, and calm status transitions", async ({
    page,
  }) => {
    const guards = attachTelemetryGuards(page);
    const viewports = [
      { width: 1280, height: 720 },
      { width: 1280, height: 800 },
      { width: 1440, height: 900 },
    ];

    await page.setViewportSize(viewports[0]);
    await page.goto("/");
    await expect(page.getByText(/It works!/i)).toBeVisible({ timeout: 15_000 });

    const measureClip = async () =>
      page.evaluate(() => {
        const scrollBody = document.querySelector<HTMLElement>('[data-testid="preview-scroll-body"]');
        const qrLive = document.querySelector<HTMLElement>("#preview .qr-live");
        const dock = document.querySelector<HTMLElement>('[data-testid="preview-export-dock"]');
        const h1 = document.querySelector<HTMLElement>("#top h1");
        if (!scrollBody || !qrLive || !dock || !h1) return null;
        const sbRect = scrollBody.getBoundingClientRect();
        const qrRect = qrLive.getBoundingClientRect();
        const dockRect = dock.getBoundingClientRect();
        const h1Rect = h1.getBoundingClientRect();
        const h1LineHeight = parseFloat(getComputedStyle(h1).lineHeight) || h1Rect.height;
        const bottomClip = Math.max(0, Math.round(qrRect.bottom - sbRect.bottom));
        const topClip = Math.max(0, Math.round(sbRect.top - qrRect.top));
        return {
          bottomClip,
          topClip,
          dockHeight: Math.round(dockRect.height),
          h1Height: Math.round(h1Rect.height),
          h1LineHeight: Math.round(h1LineHeight),
          scrollOverflow: scrollBody.scrollHeight > scrollBody.clientHeight + 8,
        };
      });

    for (const vp of viewports) {
      await page.setViewportSize(vp);
      await page.evaluate(() => window.scrollTo(0, 0));

      // Studio mode
      await page.getByRole("radio", { name: "Studio", exact: true }).click();
      await page.waitForTimeout(100);
      const studioMetrics = await measureClip();
      expect(studioMetrics, `Studio at ${vp.width}x${vp.height}`).not.toBeNull();
      expect(studioMetrics!.topClip, `Studio topClip at ${vp.width}x${vp.height}`).toBe(0);
      expect(studioMetrics!.bottomClip, `Studio bottomClip at ${vp.width}x${vp.height}`).toBe(0);

      // Print Pro mode
      await page.getByRole("radio", { name: "Print Pro", exact: true }).click();
      await page.waitForTimeout(100);
      const proMetrics = await measureClip();
      expect(proMetrics, `Print Pro at ${vp.width}x${vp.height}`).not.toBeNull();
      expect(proMetrics!.topClip, `Print Pro topClip at ${vp.width}x${vp.height}`).toBe(0);
      expect(proMetrics!.bottomClip, `Print Pro bottomClip at ${vp.width}x${vp.height}`).toBe(0);
      expect(proMetrics!.dockHeight, `Print Pro dockHeight at ${vp.width}x${vp.height}`).toBeLessThan(155);
      // Hero headline stays on a single line at >= 1280px even with Single/Batch toggle
      expect(
        proMetrics!.h1Height,
        `Hero h1 single-line at ${vp.width}x${vp.height}`,
      ).toBeLessThanOrEqual(Math.round(proMetrics!.h1LineHeight * 1.45));
    }

    // Overflow scroll cue: visible when overflowing, hidden when scrolled to bottom
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => window.scrollTo(0, 0));
    const scrollCue = page.getByTestId("preview-scroll-cue");
    await expect(scrollCue).toBeVisible();
    await page.getByTestId("preview-scroll-body").evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await expect(scrollCue).toBeHidden();
    await page.getByTestId("preview-scroll-body").evaluate((el) => {
      el.scrollTop = 0;
    });

    // Print Vector popover: open, verify 5 presets + custom mm + bleed checkbox, update summary, Escape restores focus
    const settingsTrigger = page.getByTestId("print-vector-settings-trigger");
    await expect(settingsTrigger).toHaveText(/50mm · bleed/);
    await settingsTrigger.click();
    for (const preset of ["25mm", "35mm", "50mm", "75mm", "100mm"]) {
      await expect(page.getByRole("button", { name: preset, exact: true })).toBeVisible();
    }
    await expect(page.getByLabel("Custom print width in millimeters")).toBeVisible();
    await page.getByRole("button", { name: "75mm", exact: true }).click();
    await expect(settingsTrigger).toHaveText(/75mm · bleed/);
    await page.getByRole("checkbox", { name: /Crop marks \+ 3mm bleed/i }).uncheck();
    await expect(settingsTrigger).toHaveText(/^75mm$/);
    await page.keyboard.press("Escape");
    await expect(settingsTrigger).toBeFocused();

    // Calm status transitions: typing shows CHECKING SCAN... without flashing CHECK THE NOTES BELOW
    const linkInput = page.getByPlaceholder("your-site.com");
    await linkInput.fill("https://example.com/calm-status-check");
    const previewHeader = page.locator("#preview > div").nth(1);
    await expect(previewHeader).toContainText(/checking scan\.\.\./i);
    await expect(previewHeader).not.toContainText(/check the notes below/i);
    await expect(previewHeader).toContainText(/ready to scan/i, { timeout: 15_000 });

    // Clearing the URL switches to FIX ERRORS TO EXPORT with solid bg-danger dot and danger stripe
    await linkInput.fill("");
    await expect(previewHeader).toContainText(/fix errors to export/i);
    const statusDot = page.getByTestId("preview-status-dot");
    await expect(statusDot).toHaveClass(/bg-danger/);
    await expect(statusDot).not.toHaveClass(/pulse-dot/);
    const stripeBg = await page.locator("#preview > div").first().evaluate((el) => (el as HTMLElement).style.background);
    expect(stripeBg).toBe("var(--t-danger)");

    expect(guards.outbound).toEqual([]);
    expect(guards.consoleErrors).toEqual([]);
    expect(guards.pageErrors).toEqual([]);
  });
});
