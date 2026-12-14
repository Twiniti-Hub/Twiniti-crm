import { translateLabel as t, useLanguage } from "../lib/i18n";
import { Navigate, Outlet, Route, Routes, useLocation } from "react-router";
import { useEffect, useState, type ReactNode } from "react";
import { api } from "../lib/api";
import type { Me } from "../lib/me";
import { AcceptInvitePage } from "../pages/AcceptInvitePage";
import { OAuthConsentPage } from "../pages/OAuthConsentPage";
import { AgentsPage } from "../pages/AgentsPage";
import { AttentionPage } from "../pages/AttentionPage";
import { BillingPage } from "../pages/BillingPage";
import { CampaignsPage } from "../pages/CampaignsPage";
import { CompanyDetailPage } from "../pages/CompanyDetailPage";
import { CompaniesPage } from "../pages/CompaniesPage";
import { ContactDetailPage } from "../pages/ContactDetailPage";
import { ContactsPage } from "../pages/ContactsPage";
import { DeliverabilityPage } from "../pages/DeliverabilityPage";
import { DigitalWorkersPage } from "../pages/DigitalWorkersPage";
import { FormsPage } from "../pages/FormsPage";
import { HelpPage } from "../pages/HelpPage";
import { ImportPage } from "../pages/ImportPage";
import { OverviewPage } from "../pages/OverviewPage";
import { SegmentsPage } from "../pages/SegmentsPage";
import { SettingsPage } from "../pages/SettingsPage";
import { SuperAdminPage } from "../pages/SuperAdminPage";
import { WorkflowsPage } from "../pages/WorkflowsPage";
import { Shell } from "./Shell";

function WorkspaceGate() {
  useLanguage();
  const location = useLocation();
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api("/api/v1/me")
      .then((res) => setMe(res.data as Me))
      .catch(() => setMe(null))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <div className="banner info">{t("Loading workspace…")}</div>;
  }

  if (location.pathname.startsWith("/super-admin") || !me || !me.isSuperAdmin || me.organizationId) {
    return <Outlet />;
  }
  return <Navigate to="/super-admin" replace />;
}

function CompanyFeature({ children }: { children: ReactNode }) {
  useLanguage();
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    api("/api/v1/me")
      .then((res) => setMe(res.data as Me))
      .catch(() => setMe(null))
      .finally(() => setLoading(false));
  }, []);
  if (loading) return <div className="banner info">{t("Loading workspace…")}</div>;
  return me?.workspaceKind === "personal" ? <Navigate to="/" replace /> : <>{children}</>;
}

export function CrmRoutes() {
  useLanguage();
  return (
    <Routes>
      {/* Personal members can still accept a company invite without leaving CRM auth. */}
      <Route path="accept-invite" element={<AcceptInvitePage />} />
      <Route path="oauth/consent" element={<OAuthConsentPage />} />
      <Route element={<Shell />}>
        <Route element={<WorkspaceGate />}>
        <Route index element={<OverviewPage />} />
        <Route path="contacts" element={<ContactsPage />} />
        <Route path="contacts/:id" element={<ContactDetailPage />} />
        <Route path="import" element={<ImportPage />} />
        <Route path="companies" element={<CompaniesPage />} />
        <Route path="companies/:id" element={<CompanyDetailPage />} />
        <Route path="segments" element={<CompanyFeature><SegmentsPage /></CompanyFeature>} />
        <Route path="campaigns" element={<CompanyFeature><CampaignsPage /></CompanyFeature>} />
        <Route path="forms" element={<CompanyFeature><FormsPage /></CompanyFeature>} />
        <Route path="workflows" element={<CompanyFeature><WorkflowsPage /></CompanyFeature>} />
        <Route path="agents" element={<AgentsPage />} />
        <Route path="attention" element={<AttentionPage />} />
        <Route path="digital-workers" element={<CompanyFeature><DigitalWorkersPage /></CompanyFeature>} />
        <Route path="deliverability" element={<CompanyFeature><DeliverabilityPage /></CompanyFeature>} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="billing" element={<BillingPage />} />
        <Route path="help" element={<HelpPage />} />
        <Route path="super-admin" element={<SuperAdminPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Route>
    </Routes>
  );
}
