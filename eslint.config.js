import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";
import { defineConfig, globalIgnores } from "eslint/config";

export default defineConfig([
  globalIgnores([
    "dist",
    "dist-electron",
    "coverage",
    "playwright-report",
    "test-results",
    // Vendored reference implementation (kept verbatim, excluded from lint)
    "src/lib/qrcodegen",
  ]),
  {
    files: ["**/*.{ts,tsx}"],
    extends: [
      js.configs.recommended,
      ...tseslint.configs.recommended,
      reactHooks.configs.flat["recommended-latest"],
    ],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
    },
  },
  {
    files: [
      "src/**/*.test.ts",
      "src/**/*.test.tsx",
      "src/test/**/*.ts",
      "vitest.config.ts",
      "playwright.config.ts",
      "e2e/**/*.ts",
    ],
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
    },
  },
  {
    files: [
      "electron/**/*.cjs",
      "electron/**/*.js",
      "*.config.js",
      "*.config.ts",
      "scripts/**/*.mjs",
    ],
    extends: [js.configs.recommended],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.node,
    },
    rules: {
      "no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
    },
  },
  {
    files: ["scripts/generate-og-image.mjs"],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser },
    },
  },
  {
    files: ["electron/**/*.{js,cjs}"],
    languageOptions: {
      sourceType: "commonjs",
    },
  },
  {
    files: ["scripts/sw.template.js"],
    extends: [js.configs.recommended],
    languageOptions: {
      ecmaVersion: 2022,
      globals: { ...globals.serviceworker, __PRECACHE_ASSETS__: "readonly" },
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: { "react-refresh": reactRefresh },
    rules: {
      // useToast is consumed across the app from the ui module.
      "react-refresh/only-export-components": [
        "error",
        { allowExportNames: ["useToast"] },
      ],
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/**/*.test.{ts,tsx}", "src/test/**"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "Literal[value=/(?:^|[\\s:!])outline-none(?:$|[\\s!])/]",
          message:
            "Avoid Tailwind v3 `outline-none` in production code (it hides focus outlines in forced-colors mode). Use `outline-hidden` instead.",
        },
        {
          selector: "TemplateElement[value.raw=/(?:^|[\\s:!])outline-none(?:$|[\\s!])/]",
          message:
            "Avoid Tailwind v3 `outline-none` in production code (it hides focus outlines in forced-colors mode). Use `outline-hidden` instead.",
        },
      ],
    },
  },
]);
