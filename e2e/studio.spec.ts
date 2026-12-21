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

  test("wraps batch row switcher, enlarges mobile steppers, and keeps SKU titles readable at 320x568, 390x844, and 1280x800", async ({
    page,
  }) => {
    const guards = attachTelemetryGuards(page);
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/");
    await expect(page.getByText(/It works!/i)).toBeVisible({ timeout: 15_000 });

    // Enter Print Pro -> Batch CSV (empty state first)
    await page.getByRole("radio", { name: "Print Pro", exact: true }).click();
    await page.getByRole("radio", { name: "Batch CSV", exact: true }).click();

    const switcher = page.getByTestId("batch-row-switcher");
    const indicator = page.getByTestId("batch-row-indicator");
    const mobileBar = page.getByTestId("mobile-preview-bar");
    const mobileTitle = page.getByTestId("mobile-preview-title");
    const proofBtn = page.getByRole("button", { name: /Jump to live QR proof/i });

    // Empty-state prompt wraps cleanly on 320px and 390px without horizontal clipping or overflow
    for (const viewport of [
      { width: 320, height: 568 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(viewport);
      await switcher.scrollIntoViewIfNeeded();
      await expect(indicator).toContainText("Sample preview");

      const emptyMetrics = await page.evaluate(() => {
        const ind = document.querySelector('[data-testid="batch-row-indicator"]') as HTMLElement;
        const title = document.querySelector('[data-testid="mobile-preview-title"]') as HTMLElement;
        const btn = document.querySelector('button[aria-label="Jump to live QR proof"]') as HTMLElement;
        return {
          pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
          indicatorClip: ind.scrollWidth - ind.clientWidth,
          titleClip: title.scrollWidth - title.clientWidth,
          titleRight: title.getBoundingClientRect().right,
          btnLeft: btn.getBoundingClientRect().left,
        };
      });

      expect(emptyMetrics.pageOverflow, `empty overflow at ${viewport.width}`).toBeLessThanOrEqual(0);
      expect(emptyMetrics.indicatorClip, `empty indicator clip at ${viewport.width}`).toBeLessThanOrEqual(1);
      expect(emptyMetrics.titleClip, `empty mobile title clip at ${viewport.width}`).toBeLessThanOrEqual(1);
      expect(emptyMetrics.titleRight, `empty mobile title overlap at ${viewport.width}`).toBeLessThanOrEqual(
        emptyMetrics.btnLeft + 1,
      );
    }

    // Load 3-row demo and advance to Row 3 (HOODIE-OLV-L · AUTHENTICITY)
    await page.getByRole("button", { name: /Load 3-row demo/i }).click();
    await expect(indicator).toHaveText("Row 1 of 3 · TEE-BLK-S");

    const nextBtn = page.getByRole("button", { name: "Next sample row" });
    const prevBtn = page.getByRole("button", { name: "Previous sample row" });
    await nextBtn.click();
    await nextBtn.click();
    await expect(indicator).toHaveText("Row 3 of 3 · HOODIE-OLV-L");
    await expect(page.getByTestId("batch-row-caption")).toHaveText("AUTHENTICITY");

    // Verify 320x568 and 390x844 mobile layouts
    for (const viewport of [
      { width: 320, height: 568 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(viewport);
      await switcher.scrollIntoViewIfNeeded();
      await expect(mobileBar).toBeVisible();
      await expect(mobileTitle).toHaveText("Row 3 of 3 · HOODIE-OLV-L");
      await expect(proofBtn).toBeVisible();

      const mobileMetrics = await page.evaluate(() => {
        const prev = document.querySelector('button[aria-label="Previous sample row"]') as HTMLElement;
        const next = document.querySelector('button[aria-label="Next sample row"]') as HTMLElement;
        const ind = document.querySelector('[data-testid="batch-row-indicator"]') as HTMLElement;
        const cap = document.querySelector('[data-testid="batch-row-caption"]') as HTMLElement;
        const title = document.querySelector('[data-testid="mobile-preview-title"]') as HTMLElement;
        const proof = document.querySelector('button[aria-label="Jump to live QR proof"]') as HTMLElement;

        const prevRect = prev.getBoundingClientRect();
        const nextRect = next.getBoundingClientRect();
        const capRect = cap.getBoundingClientRect();
        const titleRect = title.getBoundingClientRect();
        const proofRect = proof.getBoundingClientRect();

        return {
          pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
          prevW: prevRect.width,
          prevH: prevRect.height,
          nextW: nextRect.width,
          nextH: nextRect.height,
          prevBottom: prevRect.bottom,
          capTop: capRect.top,
          indicatorClip: ind.scrollWidth - ind.clientWidth,
          captionClip: cap.scrollWidth - cap.clientWidth,
          titleClip: title.scrollWidth - title.clientWidth,
          titleRight: titleRect.right,
          proofLeft: proofRect.left,
        };
      });

      expect(mobileMetrics.pageOverflow, `page overflow at ${viewport.width}`).toBeLessThanOrEqual(0);
      expect(mobileMetrics.prevW, `prev width at ${viewport.width}`).toBeGreaterThanOrEqual(36);
      expect(mobileMetrics.prevH, `prev height at ${viewport.width}`).toBeGreaterThanOrEqual(36);
      expect(mobileMetrics.nextW, `next width at ${viewport.width}`).toBeGreaterThanOrEqual(36);
      expect(mobileMetrics.nextH, `next height at ${viewport.width}`).toBeGreaterThanOrEqual(36);
      expect(mobileMetrics.indicatorClip, `indicator clip at ${viewport.width}`).toBeLessThanOrEqual(1);
      expect(mobileMetrics.captionClip, `caption clip at ${viewport.width}`).toBeLessThanOrEqual(1);
      expect(mobileMetrics.capTop, `caption wraps below steppers at ${viewport.width}`).toBeGreaterThanOrEqual(
        mobileMetrics.prevBottom - 1,
      );
      expect(mobileMetrics.titleClip, `mobile bar title clip at ${viewport.width}`).toBeLessThanOrEqual(1);
      expect(mobileMetrics.titleRight, `mobile bar title overlap at ${viewport.width}`).toBeLessThanOrEqual(
        mobileMetrics.proofLeft + 1,
      );
    }

    // Verify 1280x800 desktop layout stays single-line with 24x24px steppers
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(mobileBar).toBeHidden();

    const desktopMetrics = await page.evaluate(() => {
      const prev = document.querySelector('button[aria-label="Previous sample row"]') as HTMLElement;
      const next = document.querySelector('button[aria-label="Next sample row"]') as HTMLElement;
      const cap = document.querySelector('[data-testid="batch-row-caption"]') as HTMLElement;
      const prevRect = prev.getBoundingClientRect();
      const nextRect = next.getBoundingClientRect();
      const capRect = cap.getBoundingClientRect();
      return {
        prevW: prevRect.width,
        prevH: prevRect.height,
        nextW: nextRect.width,
        nextH: nextRect.height,
        verticalCenterDelta: Math.abs(
          capRect.top + capRect.height / 2 - (prevRect.top + prevRect.height / 2),
        ),
      };
    });

    expect(Math.abs(desktopMetrics.prevW - 24)).toBeLessThanOrEqual(1);
    expect(Math.abs(desktopMetrics.prevH - 24)).toBeLessThanOrEqual(1);
    expect(Math.abs(desktopMetrics.nextW - 24)).toBeLessThanOrEqual(1);
    expect(Math.abs(desktopMetrics.nextH - 24)).toBeLessThanOrEqual(1);
    expect(desktopMetrics.verticalCenterDelta).toBeLessThanOrEqual(6);

    // Single-row CSV with long custom SKU & caption wraps cleanly on 320px and keeps steppers disabled
    await page.setViewportSize({ width: 320, height: 568 });
    const csvInput = page.getByLabel(/CSV or TSV batch input/i);
    await csvInput.fill(
      [
        "sku,url,caption",
        "ULTRA-LONG-CUSTOM-SKU-FILENAME-2026-EDITION,https://example.com/tag/CUSTOM,AUTHENTICATED GARMENT CARE LABEL",
      ].join("\n"),
    );
    await expect(prevBtn).toBeDisabled();
    await expect(nextBtn).toBeDisabled();
    await expect(indicator).toContainText("ULTRA-LONG-CUSTOM-SKU-FILENAME-2026-EDITION");

    const longOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(longOverflow).toBeLessThanOrEqual(0);

    expect(guards.outbound).toEqual([]);
    expect(guards.consoleErrors).toEqual([]);
    expect(guards.pageErrors).toEqual([]);
  });
});
