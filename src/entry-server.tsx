import React from "react";
import { renderToString } from "react-dom/server";
import App from "./App.tsx";
import { setServerSanitizer } from "./lib/sanitizeSvg.ts";

export function render(sanitize?: (svg: string) => string): string {
  setServerSanitizer(sanitize ?? null);
  try {
    return renderToString(
      <React.StrictMode>
        <App />
      </React.StrictMode>,
    );
  } finally {
    setServerSanitizer(null);
  }
}
