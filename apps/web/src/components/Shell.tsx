import { translateLabel as t, useLanguage } from "../lib/i18n";
import { LicenseNotice } from "./LicenseNotice";
import { useHexclaveApp, useUser } from "@hexclave/react";
import { useEffect, useState } from "react";
import { NavLink, Outlet } from "react-router";
import { authConfigured } from "../hexclave/client";
import { api, setWorkspaceContextId } from "../lib/api";
import type { Me } from "../lib/me";
import { Brand } from "./Brand";
import { LanguageSelector } from "./LanguageSelector";

const navigationSections = [
  {
    label: "Workspace",
    links: [
      { to: "/", label: "Overview", end: true },
      { to: "/attention", label: "Priority queue" },
      { to: "/contacts", label: "Contacts" },
      { to: "/companies", label: "Companies" },
      { to: "/import", label: "Import data" }
    ]
  },
  {
    label: "Growth",
    links: [
      { to: "/segments", label: "Segments" },
      { to: "/campaigns", label: "Campaigns" },
      { to: "/forms", label: "Forms" },
      { to: "/workflows", label: "Workflows" },
      { to: "/deliverability", label: "Deliverability" }
    ]
  },
  {
    label: "Agent workforce",
    links: [
      { to: "/digital-workers", label: "Digital workforce" },
      { to: "/agents", label: "Agent access" }
    ]
  },
  {
    label: "Workspace administration",
    links: [
      { to: "/settings", label: "Settings" },
      { to: "/billing", label: "Billing" },
      { to: "/help", label: "Help" }
    ]
  }
] as const;

const personalNavigationSections = [
  { label: "Relationships", links: [
    { to: "/", label: "Overview", end: true },
    { to: "/contacts", label: "Contacts" },
    { to: "/companies", label: "Companies" },
    { to: "/import", label: "Import data" }
  ] },
  { label: "Personal workspace", links: [
    { to: "/agents", label: "Agent access" },
    { to: "/settings", label: "Settings" },
    { to: "/billing", label: "Billing" },
    { to: "/help", label: "Help" }
  ] }
] as const;

function kindLabel(kind: "company" | "personal" | null | undefined) {
  if (kind === "personal") return t("Personal");
  if (kind === "company") return t("Company");
  return null;
}

function WorkspaceContext({ me }: { me: Me | null }) {
  useLanguage();
  if (!me) return null;
  const workspaces = me.workspaces ?? [];
  const region = me.regionCode ? me.regionCode.toUpperCase() : null;
  const role = t(me.isSuperAdmin ? "Super Admin" : me.role === "admin" ? "Workspace Admin" : "Workspace member");
  const kind = kindLabel(me.workspaceKind);
  const label = me.organizationName ?? t(me.isSuperAdmin ? "Global platform" : "Your workspace");
  const detail = [kind, region, role].filter(Boolean).join(" · ");
  const className = "workspace-context";

  if (workspaces.length > 1) {
    return (
      <label className={`${className} workspace-switcher`}>
        <span className="workspace-switcher-label">{t("Workspace")}</span>
        <select
          aria-label={t("Active workspace")}
          value={me.organizationId ?? ""}
          onChange={(event) => {
            const nextId = event.target.value;
            if (!nextId || nextId === me.organizationId) return;
            setWorkspaceContextId(nextId);
            window.location.assign("/");
          }}
        >
          {workspaces.map((workspace) => (
            <option key={workspace.id} value={workspace.id}>
              {kindLabel(workspace.workspaceKind)} · {workspace.name}
            </option>
          ))}
        </select>
        <span>{detail}</span>
      </label>
    );
  }

  const content = <><strong>{label}</strong><span>{detail}</span></>;
  return me.isSuperAdmin ? <NavLink to="/super-admin" className={className}>{content}</NavLink> : <div className={className}>{content}</div>;
}

function AccountFooter({ me }: { me: Me | null }) {
  useLanguage();
  const app = useHexclaveApp();
  const user = useUser();
  const label = user?.displayName ?? user?.primaryEmail ?? me?.email ?? t("Signed in");

  const signOut = async () => {
    await app.signOut({ redirectUrl: "/" });
  };

  return (
    <div className="account-block">
      <div className="account-label">
        <span className="status-dot" />
        <span className="account-name" title={label}>
          {label}
        </span>
      </div>
      <button className="sign-out" type="button" onClick={() => void signOut()}>{t("Sign out")}</button>
    </div>
  );
}

export function Shell() {
  const language = useLanguage();
  const [me, setMe] = useState<Me | null>(null);
  const [meLoading, setMeLoading] = useState(authConfigured);

  useEffect(() => {
    api("/api/v1/me")
      .then((res) => {
        const nextMe = res.data as Me;
        if (nextMe.organizationId) setWorkspaceContextId(nextMe.organizationId);
        setMe(nextMe);
      })
      .catch(() => setMe(null))
      .finally(() => setMeLoading(false));
  }, []);

  const workspaceRequired = Boolean(me?.isSuperAdmin && !me.organizationId);
  const showCrmLinks = !meLoading && !workspaceRequired;

  return (
    <main className="shell" lang={language}>
      <aside className="sidebar">
        <Brand />
        <WorkspaceContext me={me} />
        <nav aria-label={t("Workspace navigation")}>
          <details className="navigation-disclosure" open>
            <summary>{t("Menu")}</summary>
            <div className="navigation-sections">
              {(showCrmLinks ? (me?.workspaceKind === "personal" ? personalNavigationSections : navigationSections) : []).map((section) => (
                <section className="navigation-section" key={section.label} aria-label={t(section.label)}>
                  <p>{t(section.label)}</p>
                  {section.links.map((link) => (
                    <NavLink
                      key={link.to}
                      to={link.to}
                      end={"end" in link ? link.end : false}
                      className={({ isActive }) => (isActive ? "active" : undefined)}
                    >
                      {t(link.label)}
                    </NavLink>
                  ))}
                </section>
              ))}
              {me?.isSuperAdmin ? (
                <section className="navigation-section navigation-section-admin" aria-label={t("Platform administration")}>
                  <p>{t("Platform administration")}</p>
                  <NavLink to="/super-admin" className={({ isActive }) => (isActive ? "active" : undefined)}>{t("Super Admin")}</NavLink>
                </section>
              ) : null}
            </div>
          </details>
        </nav>
        <div className="sidebar-footer">
          {authConfigured ? (
            <AccountFooter me={me} />
          ) : (
            <>
              <span className="status-dot" />{t("Bootstrap mode")}</>
          )}
        </div>
      </aside>
      <section className="content">
        <LanguageSelector />
        <LicenseNotice />
        {!authConfigured ? (
          <div className="banner warning" role="status">
            Hexclave is not configured (`VITE_HEXCLAVE_PROJECT_ID` missing). The API may run in
            bootstrap mode with `AUTH_DISABLED=true`.
          </div>
        ) : null}
        <Outlet />
      </section>
    </main>
  );
}
