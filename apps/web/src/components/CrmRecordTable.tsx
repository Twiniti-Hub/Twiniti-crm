import { translateLabel as t, useLanguage } from "../lib/i18n";
import { useState } from "react";
import { Link } from "react-router";
import { DataTable } from "./aicanvas/andromeda/components/DataTable";
import { EmptyState, EmptyStateTitle, EmptyStateDescription } from "./aicanvas/andromeda/components/EmptyState";
import { CanvasSurface } from "./CanvasSurface";
import { RecordPreview, type PreviewRecord } from "./RecordPreview";

type Row = Record<string, string> & { id: string; href: string; title: string };
type Column = { key: string; label: string };

/** Server filtering/pagination stays with the page; the table previews only the loaded page. */
export function CrmRecordTable({ rows, columns, loading, error, emptyTitle, emptyDescription }: {
  rows: Row[]; columns: Column[]; loading: boolean; error: string | null; emptyTitle: string; emptyDescription: string;
}) {
  useLanguage();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = rows.find((row) => row.id === selectedId);
  const record: PreviewRecord | null = selected && !loading && !error ? {
    title: selected.title, href: selected.href,
    fields: columns.map((col) => ({ label: col.label, value: selected[col.key] })),
  } : null;
  return <CanvasSurface>
    {!loading && !error && rows.length === 0 ? <EmptyState>
      <EmptyStateTitle>{emptyTitle}</EmptyStateTitle><EmptyStateDescription>{emptyDescription}</EmptyStateDescription>
    </EmptyState> : null}
    {!loading && !error && rows.length > 0 ? <DataTable className="canvas-list"
      rows={rows} getRowKey={(row) => String(row.id)} selectedRowKey={selectedId ?? ""}
      onRowClick={(row) => setSelectedId(String(row.id))}
      columns={[
        ...columns.map((col, index) => ({ key: col.key, header: col.label, primary: index === 0,
          hideBelow: index > 1 ? "md" : undefined, fold: "info",
          render: index === 0 ? (row: Record<string, React.ReactNode>) => <Link onClick={(event) => event.stopPropagation()} to={String(row.href)}>{row[col.key] || row.title}</Link> : undefined,
        })),
        { key: "preview", header: t("Preview"), render: (row) => <button type="button" className="secondary" aria-label={`${t("Preview")} ${String(row.title)}`} onClick={(event) => { event.stopPropagation(); setSelectedId(String(row.id)); }}>{t("Preview")}</button> },
      ]}
    /> : null}
    <RecordPreview record={record} onClose={() => setSelectedId(null)} />
  </CanvasSurface>;
}
