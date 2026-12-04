import { translateLabel as t, useLanguage } from "../lib/i18n";
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { DateRangePicker } from "./aicanvas/andromeda/components/DateRangePicker";
import { TrendChart } from "./aicanvas/andromeda/components/TrendChart";
import { EmptyState, EmptyStateTitle, EmptyStateDescription } from "./aicanvas/andromeda/components/EmptyState";
import { useBreakpoint } from "./aicanvas/andromeda/components/lib/responsive";

type Day = { day: string; contacts: number };
function dateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function ContactGrowthReport() {
  useLanguage();
  const { isMobile } = useBreakpoint();
  const [range, setRange] = useState(() => {
    const end = new Date();
    const start = new Date(end);
    start.setDate(start.getDate() - 29);
    return { start, end };
  });
  const [days, setDays] = useState<Day[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const start = dateKey(range.start);
  const end = dateKey(range.end);
  useEffect(() => {
    let cancelled = false;
    setDays(null);
    setError(null);
    if ((Date.parse(end) - Date.parse(start)) / 86_400_000 >= 366 || start > end) {
      setError("Choose a date range of at most 366 days.");
      return;
    }
    api(`/api/v1/reports/contact-growth?${new URLSearchParams({ start, end })}`)
      .then((res) => { if (!cancelled) setDays(res.data as Day[]); })
      .catch((err) => { if (!cancelled) setError(err instanceof Error ? err.message : "Unable to load contact growth"); });
    return () => { cancelled = true; };
  }, [start, end, retry]);
  const total = days?.reduce((sum, day) => sum + day.contacts, 0) ?? 0;
  return <section className="canvas-report" aria-label={t("Contact growth")}>
    <div className="topbar">
      <div><h2>{t("Contact growth")}</h2><p className="muted">Active contacts added to Loop, by creation date (UTC).</p></div>
      <DateRangePicker value={range} onChange={(next) => { if (next.end) setRange({ start: next.start, end: next.end }); }} />
    </div>
    <p className="muted">{start}{" "}{t("to")}{" "}{end}. Archived and merged contacts are excluded. Overview totals above are all-time.</p>
    {error ? <div role="alert" className="banner error">{error} <button type="button" className="secondary" onClick={() => setRetry((n) => n + 1)}>{t("Retry")}</button></div>
      : days === null ? <p role="status">{t("Loading contact growth…")}</p>
      : total === 0 ? <EmptyState><EmptyStateTitle>{t("No contacts added in this period")}</EmptyStateTitle><EmptyStateDescription>Choose another date range or add contacts to your workspace.</EmptyStateDescription></EmptyState>
      : <>
        <p><strong>{total.toLocaleString()}</strong> contacts added during this period.</p>
        <TrendChart data={days} series={[{ key: "contacts", label: t("Contacts added"), role: "live" }]} xKey="day" modes={["area", "bar"]} xInterval={Math.max(0, isMobile ? days.length - 2 : Math.ceil(days.length / 6) - 1)} height={260} valueFormatter={(value) => Number(value).toLocaleString()} />
        <details className="canvas-chart-table"><summary>{t("View chart data as a table")}</summary><div><table><caption>{t("Contacts added per UTC day")}</caption><thead><tr><th scope="col">{t("Date")}</th><th scope="col">{t("Contacts added")}</th></tr></thead><tbody>{days.map((day) => <tr key={day.day}><th scope="row">{day.day}</th><td>{day.contacts}</td></tr>)}</tbody></table></div></details>
      </>}
  </section>;
}
