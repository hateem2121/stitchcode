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

  test("hides MobilePreviewBar when #preview is visible and lands #preview below header on mobile viewports in Studio and Batch CSV modes", async ({
    page,
  }) => {
    const guards = attachTelemetryGuards(page);
    const viewports = [
      { width: 320, height: 568 },
      { width: 390, height: 844 },
    ];

    for (const viewport of viewports) {
      await page.setViewportSize(viewport);
      await page.goto("/");
      await expect(page.getByText(/It works!/i)).toBeVisible({ timeout: 15_000 });

      const bar = page.getByTestId("mobile-preview-bar");
      const preview = page.locator("#preview");

      const assertBarVisible = async () => {
        await expect(bar).not.toHaveAttribute("aria-hidden", "true");
        await expect
          .poll(() =>
            bar.evaluate((el) => {
              const cs = getComputedStyle(el);
              return {
                opacity: cs.opacity,
                visibility: cs.visibility,
                inert: (el as HTMLElement).inert,
              };
            }),
          )
          .toEqual({ opacity: "1", visibility: "visible", inert: false });
      };

      const assertBarHiddenAndPreviewAligned = async () => {
        await expect(bar).toHaveAttribute("aria-hidden", "true");
        await expect
          .poll(() =>
            bar.evaluate((el) => {
              const cs = getComputedStyle(el);
              return {
                opacity: cs.opacity,
                visibility: cs.visibility,
                inert: (el as HTMLElement).inert,
              };
            }),
          )
          .toEqual({ opacity: "0", visibility: "hidden", inert: true });

        await expect
          .poll(async () => {
            const metrics = await page.evaluate(() => {
              const header = document.querySelector("header");
              const card = document.getElementById("preview");
              if (!header || !card) return null;
              const hRect = header.getBoundingClientRect();
              const pRect = card.getBoundingClientRect();
              return { headerBottom: hRect.bottom, previewTop: pRect.top };
            });
            if (!metrics) return false;
            const gap = metrics.previewTop - metrics.headerBottom;
            return gap >= -1 && gap <= 40;
          })
          .toBe(true);
      };

      // Studio mode: visible at top, hides on jump to #preview, returns on scroll back
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
      await assertBarVisible();

      await page.getByRole("button", { name: /jump to qr preview and export/i }).click();
      await expect(preview).toBeVisible();
      await assertBarHiddenAndPreviewAligned();

      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
      await assertBarVisible();

      // Switch to Print Pro -> Batch CSV mode and verify the same behavior
      await page.getByRole("radio", { name: "Print Pro", exact: true }).click();
      await page.getByRole("radio", { name: "Batch CSV", exact: true }).click();
      await expect(page.getByRole("button", { name: /Load 3-row demo/i })).toBeVisible();

      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
      await assertBarVisible();

      await page.getByRole("button", { name: /jump to live qr proof/i }).click();
      await assertBarHiddenAndPreviewAligned();

      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
      await assertBarVisible();
    }

    expect(guards.outbound).toEqual([]);
    expect(guards.consoleErrors).toEqual([]);
    expect(guards.pageErrors).toEqual([]);
  });

  test("regression suite: Version 1 Inlay stability, WYSIWYG Swap colours, zero-scroll Print Pro Card 03, CMYK/N-Up PDF, obsidian dark footer, Batch CSV persistence, and ARD manifest", async ({
    page,
    request,
  }) => {
    const guards = attachTelemetryGuards(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");
    await expect(page.getByText(/It works!/i)).toBeVisible({ timeout: 15_000 });

    // 1. /.well-known/ard.json serves valid 2026 ARD manifest JSON
    const ardRes = await request.get("/.well-known/ard.json");
    expect(ardRes.status()).toBe(200);
    const ardJson = (await ardRes.json()) as { entries: Array<{ identifier: string; type: string; url: string }> };
    expect(Array.isArray(ardJson.entries)).toBe(true);
    expect(ardJson.entries.length).toBeGreaterThanOrEqual(2);
    expect(ardJson.entries[0].identifier).toMatch(/^urn:air:/);

    // 2. Swap colours renders WYSIWYG dark paper (#1c1c1a) + white ink (#ffffff) inside SVG
    await page.getByRole("button", { name: /Swap colours/i }).click();
    const previewHtml = await page
      .getByRole("img", { name: /Live QR code preview/i })
      .evaluate((el) => el.innerHTML);
    expect(previewHtml).toContain('fill="#1c1c1a"');
    expect(previewHtml).toContain('fill="#ffffff"');
    await page.getByRole("button", { name: /Swap colours/i }).click();

    // 3. Version 1 ("hi") + uploaded PNG logo + Inlay mode never crashes
    await page.getByRole("tab", { name: /^Text$/i }).click();
    await page.getByLabel(/Your message/i).fill("hi");
    const pngBase64 =
      "iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAADklEQVR4nGNgGAWjAAMAABQAAe4tK4UAAAAASUVORK5CYII=";
    await page.getByLabel(/Upload picture to merge into QR code/i).setInputFiles({
      name: "dot.png",
      mimeType: "image/png",
      buffer: Buffer.from(pngBase64, "base64"),
    });
    await page.getByRole("radio", { name: /Into the code/i }).click();
    await expect(page.getByRole("img", { name: /Live QR code preview/i })).toBeVisible();

    // 4. Print Pro Card 03 stays generous (>=180px QR stage height at 1280x800) & exports K-Only CMYK + BleedBox + N-Up PDF
    await page.getByRole("radio", { name: "Print Pro", exact: true }).click();
    const qrBox = await page.getByRole("img", { name: /Live QR code preview/i }).boundingBox();
    expect(qrBox?.height ?? 0).toBeGreaterThanOrEqual(180);

    await page.getByRole("checkbox", { name: /K-Only CMYK/i }).check();
    await page.getByRole("checkbox", { name: /Crop marks \+ 3mm bleed/i }).check();
    const [cmykPdf] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: /Save PDF/i }).click(),
    ]);
    const cmykPath = await cmykPdf.path();
    const cmykText = readFileSync(cmykPath!).toString("latin1");
    expect(cmykText).toContain("/BleedBox");

    const [nupPdf] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: /N-up gang sheet/i }).click(),
    ]);
    expect(nupPdf.suggestedFilename()).toMatch(/up-a4\.pdf$/i);

    // 5. Batch CSV persists across Batch <-> Single switches
    await page.getByRole("radio", { name: "Batch CSV", exact: true }).click();
    await page.getByRole("button", { name: /Load 3-row demo/i }).click();
    await expect(page.getByTestId("batch-row-indicator")).toContainText("TEE-BLK-S");
    await page.getByRole("radio", { name: "Single code", exact: true }).click();
    await page.getByRole("radio", { name: "Batch CSV", exact: true }).click();
    await expect(page.getByTestId("batch-row-indicator")).toContainText("TEE-BLK-S");

    // 6. Charcoal Dark mode renders obsidian dark footer (not blinding inverted white) with 1-element strip
    await page.getByRole("button", { name: /Switch to Charcoal & Coral theme/i }).click();
    const footerMetrics = await page.evaluate(() => {
      const footer = document.querySelector("footer");
      const strip = document.querySelector(".footer-module-strip");
      return {
        bg: footer ? getComputedStyle(footer).backgroundColor : "",
        stripChildren: strip ? strip.children.length : -1,
      };
    });
    expect(footerMetrics.stripChildren).toBe(0);
    expect(footerMetrics.bg).not.toBe("rgb(243, 241, 233)");
    expect(footerMetrics.bg).not.toBe("rgb(255, 255, 255)");

    expect(guards.outbound).toEqual([]);
    expect(guards.consoleErrors).toEqual([]);
    expect(guards.pageErrors).toEqual([]);
  });
});
