import { translateLabel as t, useLanguage } from "../lib/i18n";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { formatCount } from "@twiniti/ui";
import { api } from "../lib/api";

type Deliverability = {
  recentEvents: number;
  suppressions: number;
  fromEmail?: string;
  bounceRateHint?: number;
  complaintRateHint?: number;
};

export function DeliverabilityPage() {
  useLanguage();
  const [data, setData] = useState<Deliverability | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api("/api/v1/deliverability")
      .then((res) => setData(res.data as Deliverability))
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load deliverability"));
  }, []);

  return (
    <>
      <header className="topbar">
        <div>
          <p className="eyebrow">{t("Email health")}</p>
          <h1>{t("Deliverability")}</h1>
        </div>
      </header>
      {error ? <div className="banner error">{error}</div> : null}
      <section className="metrics">
        <article>
          <span className="metric-label">{t("Recent events")}</span>
          <strong>{data ? formatCount(data.recentEvents) : "—"}</strong>
          <small>{t("Last 100 email events")}</small>
        </article>
        <article>
          <span className="metric-label">{t("Suppressions")}</span>
          <strong>{data ? formatCount(data.suppressions) : "—"}</strong>
          <small>{t("Hard bounces / complaints / unsubscribes")}</small>
        </article>
        <article>
          <span className="metric-label">{t("Hints")}</span>
          <strong>
            {data
              ? `${formatCount(data.bounceRateHint ?? 0)} / ${formatCount(data.complaintRateHint ?? 0)}`
              : "—"}
          </strong>
          <small>{t("Bounce / complaint counts in sample")}</small>
        </article>
      </section>
      {data?.fromEmail ? <p className="muted">{t("From:")}{" "}{data.fromEmail}</p> : null}
      <section className="panel" style={{ marginTop: 15 }}>
        <p className="eyebrow">{t("Setup")}</p>
        <h3>{t("Resend and BCC tracking")}</h3>
        <p className="muted">
          Campaign sending and personal BCC timeline logging use your organization&apos;s
          default Resend domain. Company admins connect the domain, paste the webhook URL
          from Settings into Resend (<code>email.received</code>), and save the matching{" "}
          <code>whsec_…</code> signing secret. Then each member copies their BCC address
          from Settings and BCCs it on customer email.
        </p>
        <p className="muted">{t("Step-by-step:")}{" "}<Link to="/help">{t("Help → Email with Resend")}</Link> ·{" "}
          <Link to="/settings">{t("Settings → Email delivery")}</Link>.
        </p>
      </section>
    </>
  );
}
