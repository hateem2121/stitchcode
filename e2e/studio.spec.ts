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

  test("keeps reverse-tabbed studio controls and anchor targets unobstructed below sticky chrome on desktop and mobile", async ({
    page,
  }) => {
    const guards = attachTelemetryGuards(page);

    const waitForScrollSettle = async () => {
      await page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            let lastY = window.scrollY;
            let stableFrames = 0;
            let totalFrames = 0;
            const step = () => {
              totalFrames += 1;
              if (Math.abs(window.scrollY - lastY) < 0.5) {
                stableFrames += 1;
              } else {
                stableFrames = 0;
                lastY = window.scrollY;
              }
              if (stableFrames >= 3 || totalFrames >= 60) {
                resolve();
              } else {
                requestAnimationFrame(step);
              }
            };
            requestAnimationFrame(step);
          }),
      );
    };

    const verifyReverseTabThroughStudio = async (
      viewport: { width: number; height: number },
      expectedScrollPaddingTop: string,
    ) => {
      await page.setViewportSize(viewport);
      await page.goto("/");
      await expect(page.getByText(/It works!/i)).toBeVisible({ timeout: 15_000 });

      const scrollPaddingTop = await page.evaluate(
        () => getComputedStyle(document.documentElement).scrollPaddingTop,
      );
      expect(scrollPaddingTop).toBe(expectedScrollPaddingTop);

      // Focus the first interactive control inside #anatomy and reverse-tab through #studio
      const anatomyFirstControl = page.locator("#anatomy button").first();
      await anatomyFirstControl.scrollIntoViewIfNeeded();
      await anatomyFirstControl.focus();
      await waitForScrollSettle();

      const obscured: Array<{
        step: number;
        label: string;
        top: number;
        bottom: number;
        stickyBottom: number;
      }> = [];
      let checkedStudioControls = 0;

      for (let step = 0; step < 120; step += 1) {
        await page.keyboard.press("Shift+Tab");
        await waitForScrollSettle();

        const snapshot = await page.evaluate(() => {
          const active = document.activeElement as HTMLElement | null;
          if (!active || active === document.body) {
            return { done: true, inStudio: false, inStickyChrome: false, label: "", top: 0, bottom: 0, stickyBottom: 0 };
          }
          const header = document.querySelector("header");
          const mobileBar = document.querySelector<HTMLElement>('[data-testid="mobile-preview-bar"]');
          const studio = document.getElementById("studio");
          const anatomy = document.getElementById("anatomy");

          const inHeader = Boolean(header?.contains(active));
          const inMobileBar = Boolean(mobileBar?.contains(active));
          const inStudio = Boolean(studio?.contains(active));
          const inAnatomy = Boolean(anatomy?.contains(active));

          let stickyBottom = 0;
          if (header) {
            const hRect = header.getBoundingClientRect();
            if (hRect.height > 0 && hRect.bottom > stickyBottom) {
              stickyBottom = hRect.bottom;
            }
          }
          if (mobileBar) {
            const mStyle = getComputedStyle(mobileBar);
            const mRect = mobileBar.getBoundingClientRect();
            if (mStyle.display !== "none" && mRect.height > 0 && mRect.bottom > stickyBottom) {
              stickyBottom = mRect.bottom;
            }
          }

          const rect = active.getBoundingClientRect();
          const label =
            active.getAttribute("aria-label") ||
            active.textContent?.trim().slice(0, 48) ||
            `${active.tagName.toLowerCase()}#${active.id}`;

          return {
            done: !inStudio && !inAnatomy,
            inStudio,
            inStickyChrome: inHeader || inMobileBar,
            label,
            top: Math.round(rect.top * 10) / 10,
            bottom: Math.round(rect.bottom * 10) / 10,
            stickyBottom: Math.round(stickyBottom * 10) / 10,
          };
        });

        if (snapshot.done) {
          break;
        }
        if (snapshot.inStudio && !snapshot.inStickyChrome) {
          checkedStudioControls += 1;
          if (snapshot.top < snapshot.stickyBottom) {
            obscured.push({
              step,
              label: snapshot.label,
              top: snapshot.top,
              bottom: snapshot.bottom,
              stickyBottom: snapshot.stickyBottom,
            });
          }
        }
      }

      expect(
        checkedStudioControls,
        `expected to traverse studio controls at ${viewport.width}x${viewport.height}`,
      ).toBeGreaterThan(10);
      expect(
        obscured,
        `obscured controls at ${viewport.width}x${viewport.height}`,
      ).toEqual([]);
    };

    // 1. Desktop (1280x800): reverse-tabbing + header anchor navigation
    await verifyReverseTabThroughStudio({ width: 1280, height: 800 }, "76px");

    for (const [label, targetId] of [
      ["Make a code", "studio"],
      ["Inside a code", "anatomy"],
      ["Tips", "checklist"],
      ["Questions", "faq"],
    ] as const) {
      await page.locator("header nav").getByRole("link", { name: label }).click();
      await waitForScrollSettle();

      const anchorMetrics = await page.evaluate((id) => {
        const header = document.querySelector("header")!;
        const target = document.getElementById(id)!;
        const heading = target.querySelector("h2");
        const headerBottom = header.getBoundingClientRect().bottom;
        const targetTop = target.getBoundingClientRect().top;
        const headingTop = heading ? heading.getBoundingClientRect().top : targetTop;
        const maxScrollY = document.documentElement.scrollHeight - window.innerHeight;
        return {
          headerBottom,
          targetTop,
          headingTop,
          clampedAtBottom: window.scrollY >= maxScrollY - 2,
        };
      }, targetId);

      expect(
        anchorMetrics.targetTop,
        `#${targetId} top should clear desktop header`,
      ).toBeGreaterThanOrEqual(anchorMetrics.headerBottom - 1);
      expect(
        anchorMetrics.headingTop,
        `#${targetId} heading should clear desktop header`,
      ).toBeGreaterThanOrEqual(anchorMetrics.headerBottom - 1);
      if (!anchorMetrics.clampedAtBottom) {
        // Avoid double-offset dead space (76px scroll-padding-top vs 61px header = ~15px gap)
        expect(
          anchorMetrics.targetTop,
          `#${targetId} top should not have excessive double-offset dead space`,
        ).toBeLessThanOrEqual(anchorMetrics.headerBottom + 32);
      }
    }

    // 2. Mobile (390x844): reverse-tabbing + MobilePreviewBar jump-to-preview
    await verifyReverseTabThroughStudio({ width: 390, height: 844 }, "132px");

    await page.locator('[data-testid="mobile-preview-bar"]').getByRole("button").click();
    await waitForScrollSettle();

    const previewMetrics = await page.evaluate(() => {
      const header = document.querySelector("header")!;
      const mobileBar = document.querySelector<HTMLElement>('[data-testid="mobile-preview-bar"]')!;
      const preview = document.getElementById("preview")!;
      const stickyBottom = Math.max(
        header.getBoundingClientRect().bottom,
        mobileBar.getBoundingClientRect().bottom,
      );
      const previewTop = preview.getBoundingClientRect().top;
      const maxScrollY = document.documentElement.scrollHeight - window.innerHeight;
      return {
        stickyBottom,
        previewTop,
        clampedAtBottom: window.scrollY >= maxScrollY - 2,
      };
    });

    expect(previewMetrics.previewTop).toBeGreaterThanOrEqual(previewMetrics.stickyBottom - 1);
    if (!previewMetrics.clampedAtBottom) {
      expect(previewMetrics.previewTop).toBeLessThanOrEqual(previewMetrics.stickyBottom + 32);
    }

    // 3. Reduced motion preserves scroll-padding-top while resetting scroll-behavior to auto
    await page.emulateMedia({ reducedMotion: "reduce" });
    const reducedStyles = await page.evaluate(() => {
      const cs = getComputedStyle(document.documentElement);
      return { scrollBehavior: cs.scrollBehavior, scrollPaddingTop: cs.scrollPaddingTop };
    });
    expect(reducedStyles.scrollBehavior).toBe("auto");
    expect(reducedStyles.scrollPaddingTop).toBe("132px");

    expect(guards.outbound).toEqual([]);
    expect(guards.consoleErrors).toEqual([]);
    expect(guards.pageErrors).toEqual([]);
  });
});
