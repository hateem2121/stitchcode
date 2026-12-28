import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource/jetbrains-mono/latin-400.css";
import "@fontsource/jetbrains-mono/latin-500.css";
import "@fontsource/jetbrains-mono/latin-700.css";
import "./index.css";
import App from "./App.tsx";
import { applyTheme, getInitialTheme } from "./lib/themes";
import { registerWebMcpTools } from "./lib/webmcp";

applyTheme(getInitialTheme());
if (typeof window !== "undefined") {
  window.requestAnimationFrame(() => {
    document.documentElement.classList.add("theme-ready");
  });
}

/* Electron macOS hiddenInset window-controls padding & drag region */
if (
  typeof navigator !== "undefined" &&
  /\bElectron\b/i.test(navigator.userAgent) &&
  /Mac/i.test(navigator.platform || navigator.userAgent)
) {
  document.body.classList.add("electron-mac");
}

/* Progressive-enhancement 2026 WebMCP local agent tools (zero-network) */
registerWebMcpTools();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

/* Offline-first: register the service worker in web production builds only
   (skip inside Electron's packaged `app:` custom scheme). */
if (
  import.meta.env.PROD &&
  "serviceWorker" in navigator &&
  window.location.protocol !== "app:"
) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("./sw.js", { updateViaCache: "none" })
      .then((registration) => {
        /* User-approved updates (2026 best practice): detect a new worker,
           show a small banner, and only skip waiting when the user accepts.
           Forced skipWaiting could serve half-old pages mid-session. */
        const onUpdateFound = () => {
          const installing = registration.installing;
          if (!installing) return;
          installing.addEventListener("statechange", () => {
            if (installing.state === "installed" && navigator.serviceWorker.controller) {
              showUpdateBanner(installing);
            }
          });
        };
        registration.addEventListener("updatefound", onUpdateFound);
        if (registration.waiting && navigator.serviceWorker.controller) {
          showUpdateBanner(registration.waiting);
        }

        /* long-lived tabs: re-check for updates hourly */
        window.setInterval(
          () => {
            registration.update().catch(() => {});
          },
          60 * 60 * 1000,
        );
      })
      .catch(() => {
        /* insecure context or unsupported browser — the studio still works online */
      });
  });
}

let reloading = false;
function showUpdateBanner(worker: ServiceWorker) {
  if (document.getElementById("sw-update-bar")) return;
  const bar = document.createElement("div");
  bar.id = "sw-update-bar";
  bar.className = "sw-update-bar";
  bar.setAttribute("role", "region");
  bar.setAttribute("aria-label", "App update available");
  const label = document.createElement("span");
  label.textContent = "A new version of StitchCode is ready";
  const update = document.createElement("button");
  update.type = "button";
  update.className = "sw-update-btn";
  update.textContent = "Update";
  const dismiss = document.createElement("button");
  dismiss.type = "button";
  dismiss.className = "sw-update-dismiss";
  dismiss.textContent = "Later";
  update.addEventListener("click", () => {
    navigator.serviceWorker.addEventListener(
      "controllerchange",
      () => {
        if (reloading) return;
        reloading = true;
        window.location.reload();
      },
      { once: true },
    );
    worker.postMessage({ type: "SKIP_WAITING" });
    bar.remove();
  });
  dismiss.addEventListener("click", () => bar.remove());
  bar.append(label, update, dismiss);
  document.body.append(bar);
}
