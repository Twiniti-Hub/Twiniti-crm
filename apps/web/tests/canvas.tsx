// Local browser-test entry only; not included in Vite's production HTML input.
import { createRoot } from "react-dom/client";
import { MemoryRouter, Routes, Route } from "react-router";
import { OverviewPage } from "../src/pages/OverviewPage";
import { ContactsPage } from "../src/pages/ContactsPage";
import { CompaniesPage } from "../src/pages/CompaniesPage";
import { ImportPage } from "../src/pages/ImportPage";
import { Shell } from "../src/components/Shell";
import { SegmentsPage } from "../src/pages/SegmentsPage";
import { SettingsPage } from "../src/pages/SettingsPage";
import { HelpPage } from "../src/pages/HelpPage";
import "../src/styles.css";
import "../src/application-theme.css";
import "../src/canvas.css";

const screen = new URLSearchParams(location.search).get("screen") ?? "overview";
const withShell = new URLSearchParams(location.search).has("shell");
const routes = <>
  <Route path="/overview" element={<OverviewPage />} />
  <Route path="/contacts" element={<ContactsPage />} />
  <Route path="/companies" element={<CompaniesPage />} />
  <Route path="/import" element={<ImportPage />} />
  <Route path="/segments" element={<SegmentsPage />} />
  <Route path="/settings" element={<SettingsPage />} />
  <Route path="/help" element={<HelpPage />} />
  <Route path="*" element={<h1>Full record</h1>} />
</>;
createRoot(document.getElementById("root")!).render(<MemoryRouter initialEntries={[`/${screen}?view=list`]}>
  {withShell ? <Routes><Route element={<Shell />}>{routes}</Route></Routes> :
    <div className="shell"><main style={{ padding: 12, width: "100%", minWidth: 0 }}><Routes>{routes}</Routes></main></div>}
</MemoryRouter>);
