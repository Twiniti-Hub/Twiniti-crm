import { translateLabel as t, useLanguage } from "../lib/i18n";
import { lazy, Suspense, useEffect, useState } from "react";
import { api } from "../lib/api";
import { CanvasSurface } from "../components/CanvasSurface";
import { StatTile } from "../components/aicanvas/andromeda/components/StatTile";
const ContactGrowthReport = lazy(() => import("../components/ContactGrowthReport").then((module) => ({ default: module.ContactGrowthReport })));

type Overview = {
  contacts: number;
  campaigns: number;
  segments: number;
  attributionModel?: string;
  freshness?: string;
  definition?: string;
};

type Me = {
  type: string;
  id: string;
  organizationId: string;
  role?: string;
  email?: string | null;
  displayName?: string | null;
};

export function OverviewPage() {
  useLanguage();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [overviewRes, meRes] = await Promise.all([
          api("/api/v1/reports/overview"),
          api("/api/v1/me")
        ]);
        if (cancelled) return;
        setOverview(overviewRes.data as Overview);
        setMe(meRes.data as Me);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load overview");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      <header className="topbar">
        <div>
          <p className="eyebrow">{t("Marketing workspace")}</p>
          <h1>{t("Overview")}</h1>
        </div>
      </header>
      {error ? <div className="banner error">{error}</div> : null}
      <CanvasSurface>
        <section className="canvas-metrics" aria-label={t("Workspace totals")}>
          <StatTile label={t("Total contacts")} value={overview?.contacts ?? "—"} deltaLabel={me ? `${me.displayName ?? me.email ?? me.type}` : t("Loading actor…")} />
          <StatTile label={t("Active segments")} value={overview?.segments ?? "—"} deltaLabel={overview?.definition ?? t("Segment counts")} />
          <StatTile label={t("Campaigns")} value={overview?.campaigns ?? "—"} deltaLabel={overview?.attributionModel ?? "last_touch"} />
        </section>
        <Suspense fallback={<p role="status">{t("Loading contact growth…")}</p>}><ContactGrowthReport /></Suspense>
      </CanvasSurface>
      {overview?.freshness ? (
        <p className="muted">{t("Freshness:")}{" "}{new Date(overview.freshness).toLocaleString()}</p>
      ) : null}
    </>
  );
}
