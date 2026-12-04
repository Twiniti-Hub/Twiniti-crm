import { SessionExit, SessionExitLink } from "./components/SessionExit";
import { hasHexclaveSessionCookie, isSignOutPath } from "./lib/sessionRoutes";
import { StrictMode, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { authConfigured, hexclaveApp } from "./hexclave/client";
import "./styles.css";
import "./analytics-consent.css";
import "./application-theme.css";
import "./canvas.css";
import {
  getAnalyticsConsent,
  initializeGoogleAnalytics,
  initializeMicrosoftClarity,
  mountAnalyticsConsentBanner,
  shouldLoadClientGoogleAnalytics
} from "@twiniti/analytics";

const googleAnalyticsIdRaw =
  import.meta.env.VITE_GOOGLE_ANALYTICS_ID?.trim() || import.meta.env.Google_Analytics?.trim() || "";
const googleAnalyticsId = shouldLoadClientGoogleAnalytics(googleAnalyticsIdRaw, {
  environmentLabel: import.meta.env.VITE_ENVIRONMENT_LABEL
})
  ? googleAnalyticsIdRaw
  : "";
const microsoftClarityId = import.meta.env.VITE_MICROSOFT_CLARITY_ID?.trim() || "xyd0gcl234";
const analyticsConfigured = Boolean(googleAnalyticsId || microsoftClarityId);
const applicationFontStylesheetId = "loop-application-fonts";
const applicationFontStylesheetUrl =
  "https://fonts.googleapis.com/css2?family=Hanken+Grotesk:wght@500;600;700&family=Inter:wght@400;500;600;700&display=swap";

function ApplicationFontLoader() {
  useEffect(() => {
    const sync = () => {
      const applicationSurface = document.querySelector(".shell, .auth-page");
      const current = document.getElementById(applicationFontStylesheetId);
      if (applicationSurface && !current) {
        const stylesheet = document.createElement("link");
        stylesheet.id = applicationFontStylesheetId;
        stylesheet.rel = "stylesheet";
        stylesheet.href = applicationFontStylesheetUrl;
        document.head.append(stylesheet);
      } else if (!applicationSurface && current) {
        current.remove();
      }
    };
    const observer = new MutationObserver(sync);
    observer.observe(root!, { childList: true, subtree: true });
    sync();
    return () => {
      observer.disconnect();
      document.getElementById(applicationFontStylesheetId)?.remove();
    };
  }, []);
  return null;
}

function initializeOptionalAnalytics(): void {
  if (googleAnalyticsId) {
    initializeGoogleAnalytics(googleAnalyticsId);
  }
  if (microsoftClarityId) {
    initializeMicrosoftClarity(microsoftClarityId);
  }
}

if (analyticsConfigured) {
  if (getAnalyticsConsent() === "granted") {
    initializeOptionalAnalytics();
  } else if (getAnalyticsConsent() === null) {
    mountAnalyticsConsentBanner({ onAccept: initializeOptionalAnalytics });
  }
}

const root = document.getElementById("root");
if (!root) {
  throw new Error("Root element #root not found");
}

type HealthResponse = {
  status?: string;
  authMode?: string;
};

function BootstrapApp() {
  const [authEnabled, setAuthEnabled] = useState<boolean | null>(authConfigured ? null : false);

  useEffect(() => {
    let cancelled = false;
    if (!authConfigured) {
      setAuthEnabled(false);
      return;
    }
    fetch("/health", { credentials: "include", signal: AbortSignal.timeout(8000) })
      .then(async (res) => {
        const health = (await res.json().catch(() => ({}))) as HealthResponse;
        if (!cancelled) {
          setAuthEnabled(health.authMode !== "bootstrap");
        }
      })
      .catch(() => {
        if (!cancelled) {
          // If the health probe fails, prefer the configured auth path over silently dropping auth.
          setAuthEnabled(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (isSignOutPath(window.location.pathname)) return <SessionExit />;

  if (authEnabled == null) {
    return (
      <div className="banner info">
        Loading workspace…
        {hasHexclaveSessionCookie() ? <SessionExitLink /> : null}
      </div>
    );
  }

  return (
    <Suspense fallback={<div className="banner info">Loading…</div>}>
      <App authEnabled={authEnabled} />
    </Suspense>
  );
}

createRoot(root).render(
  <StrictMode>
    <ApplicationFontLoader />
    <BootstrapApp />
  </StrictMode>
);
