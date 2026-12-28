import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { _electron as electron, expect, test } from "@playwright/test";

const distIndex = resolve(process.cwd(), "dist/index.html");
const mainEntry = resolve(process.cwd(), "electron/main.cjs");
const headlessLinux = process.platform === "linux" && !process.env.DISPLAY;

test.describe("StitchCode Electron Desktop App E2E", () => {
  test.skip(
    !existsSync(distIndex) || headlessLinux,
    "Requires built dist/index.html and a display server (or xvfb-run on Linux).",
  );

  test("boots on app://local with zero errors, allows Copy PNG/SVG clipboard writes, and blocks external navigation", async () => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    const app = await electron.launch({
      args: [mainEntry, ...(process.platform === "linux" ? ["--no-sandbox"] : [])],
    });

    try {
      const page = await app.firstWindow();
      page.on("console", (msg) => {
        if (msg.type() === "error" || /Content Security Policy|Refused to/i.test(msg.text())) {
          consoleErrors.push(msg.text());
        }
      });
      page.on("pageerror", (err) => pageErrors.push(err.message));

      await page.waitForLoadState("domcontentloaded");
      expect(page.url()).toMatch(/^app:\/\/local\//);

      // Default QR renders and decodes locally inside Electron with strict CSP + SRI
      await expect(page.getByText(/Ready to scan! Verified/i)).toBeVisible({ timeout: 20_000 });
      await expect(page.getByText(/Example · Edit in Step 01/i)).toBeVisible();

      // RED-16 regression: clipboard-sanitized-write must be permitted for app://local/
      await page.getByRole("button", { name: "Copy SVG to clipboard" }).click();
      await expect(page.getByText(/SVG copied to clipboard/i)).toBeVisible({ timeout: 5_000 });

      await page.getByRole("button", { name: "Copy PNG to clipboard" }).click();
      await expect(page.getByText(/Image copied to clipboard/i)).toBeVisible({ timeout: 5_000 });

      // Security check: external navigation via window.location must be blocked by will-navigate
      await page.evaluate(() => {
        try {
          window.location.href = "https://example.com/blocked-by-electron";
        } catch {
          /* expected */
        }
      });
      await page.waitForTimeout(300);
      expect(page.url()).toMatch(/^app:\/\/local\//);

      expect(consoleErrors).toEqual([]);
      expect(pageErrors).toEqual([]);

      // Security check: strict CSP must block injected inline <script> execution
      const inlineExecuted = await page.evaluate(() => {
        const s = document.createElement("script");
        s.textContent = "window.__cspBypassed = true;";
        document.head.appendChild(s);
        return Boolean((window as unknown as { __cspBypassed?: boolean }).__cspBypassed);
      });
      expect(inlineExecuted).toBe(false);
    } finally {
      await app.close();
    }
  });
});
