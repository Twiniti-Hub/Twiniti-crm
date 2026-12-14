import { translateLabel as t, useLanguage } from "../lib/i18n";
import { Link } from "react-router";
import { Drawer, DrawerHeader, DrawerTitle, DrawerDescription, DrawerBody, DrawerFooter } from "./aicanvas/andromeda/components/Drawer";

export type PreviewRecord = { title: string; href: string; fields: { label: string; value: string }[] };

/** Uses only fields already returned by the authorized list request. */
export function RecordPreview({ record, onClose }: { record: PreviewRecord | null; onClose: () => void }) {
  const language = useLanguage();
  return <Drawer lang={language} open={record !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
    <DrawerHeader>
      <DrawerTitle>{record?.title ?? t("Record preview")}</DrawerTitle>
      <DrawerDescription>Quick preview. Open the full record to view activity or make changes.</DrawerDescription>
    </DrawerHeader>
    <DrawerBody>
      <dl className="canvas-record-fields">{record?.fields.map(({ label, value }, i) => <div key={`${label}-${i}`}><dt>{label}</dt><dd>{value || "—"}</dd></div>)}</dl>
    </DrawerBody>
    <DrawerFooter>
      <button type="button" className="secondary" onClick={onClose}>{t("Close preview")}</button>
      {record ? <Link className="primary" to={record.href}>{t("Open full record")}</Link> : null}
    </DrawerFooter>
  </Drawer>;
}
