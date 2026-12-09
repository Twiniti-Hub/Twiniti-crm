import { useHexclaveApp } from "@hexclave/react";
import { translateLabel as t, useLanguage } from "../lib/i18n";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { api } from "../lib/api";
import { normalizeRegionalApiBase } from "../lib/oauthConsentRegionalApi";
import type { Me } from "../lib/me";
import { MCP_OAUTH_SCOPES_SUPPORTED, type McpOAuthScope } from "@twiniti/contracts";

const SCOPE_LABELS: Record<McpOAuthScope, string> = {
  "contacts:read": "Read contacts and timelines",
  "segments:read": "Read saved segments",
  "contacts:create": "Create contacts",
  "contacts:update": "Update or upsert contacts",
  "campaigns:create": "Create campaign drafts",
  "campaigns:preview": "Preview campaign status",
  "email_events:write": "Log outbound email events (does not send mail)"
};

export function OAuthConsentPage() {
  useLanguage();
  const app = useHexclaveApp();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const request = params.get("request");
  const [me, setMe] = useState<Me | null>(null);
  const [meLoading, setMeLoading] = useState(true);
  const [selected, setSelected] = useState<McpOAuthScope[]>([...MCP_OAUTH_SCOPES_SUPPORTED]);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api("/api/v1/me")
      .then((res) => setMe(res.data as Me))
      .catch(() => setMe(null))
      .finally(() => setMeLoading(false));
  }, []);

  useEffect(() => {
    if (meLoading || me) return;
    if (!app) return;
    const returnTo = `/oauth/consent?${params.toString()}`;
    navigate(`/sign-in?after=${encodeURIComponent(returnTo)}`, { replace: true });
  }, [app, me, meLoading, navigate, params]);

  const writeScopes = useMemo(
    () => selected.filter((scope) => !scope.endsWith(":read") && scope !== "campaigns:preview"),
    [selected]
  );

  async function approve() {
    if (!request) {
      setStatus(t("Missing authorization request."));
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      const payload = JSON.stringify({ request, scopes: selected });
      let res;
      try {
        res = await api("/api/v1/mcp-oauth/consent/approve", { method: "POST", body: payload });
      } catch (error) {
        const typed = error as Error & {
          errorCode?: string;
          errorDetails?: { regionalApiBase?: string };
        };
        if (typed.errorCode !== "wrong_home_region" || !typed.errorDetails?.regionalApiBase) {
          throw error;
        }
        const regionalApiBase = normalizeRegionalApiBase(typed.errorDetails.regionalApiBase);
        if (!regionalApiBase) {
          throw new Error(t("This workspace must be approved on its home region, but that region is not configured for this app build."));
        }
        res = await api("/api/v1/mcp-oauth/consent/approve", {
          method: "POST",
          body: payload,
          baseUrl: regionalApiBase
        });
      }
      const redirectUrl = (res.data as { redirectUrl?: string }).redirectUrl;
      if (redirectUrl) {
        window.location.assign(redirectUrl);
        return;
      }
      setStatus(t("Approval succeeded but no redirect was returned."));
    } catch (error) {
      setStatus(error instanceof Error ? error.message : t("Could not approve this connection."));
    } finally {
      setBusy(false);
    }
  }

  if (!request) {
    return <div className="banner warning">{t("This authorization link is incomplete.")}</div>;
  }

  if (meLoading || (!me && app)) {
    return null;
  }

  return (
    <div className="shell" style={{ maxWidth: 640, margin: "2rem auto", padding: "1rem" }}>
      <h1>{t("Connect an app to Twiniti Loop")}</h1>
      <p>{t("Review the permissions below. This connection is bound to your current workspace.")}</p>
      {!me?.organizationId ? <div className="banner info">{t("Sign in and choose a workspace to continue.")}</div> : null}
      <fieldset>
        <legend>{t("Permissions")}</legend>
        <ul className="list-plain">
          {MCP_OAUTH_SCOPES_SUPPORTED.map((scope) => (
            <li key={scope}>
              <label>
                <input
                  type="checkbox"
                  checked={selected.includes(scope)}
                  onChange={(event) => {
                    setSelected((current) =>
                      event.target.checked ? [...current, scope] : current.filter((value) => value !== scope)
                    );
                  }}
                />
                {" "}
                {t(SCOPE_LABELS[scope])}
                <span className="muted"> ({scope})</span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
      {writeScopes.length > 0 ? (
        <div className="banner warning">
          {t("This app may change data in your workspace:")} {writeScopes.join(", ")}
        </div>
      ) : null}
      {status ? <div className="banner error">{status}</div> : null}
      <div className="actions">
        <button type="button" className="primary" disabled={busy || !me?.organizationId} onClick={() => void approve()}>
          {busy ? t("Approving…") : t("Allow access")}
        </button>
      </div>
    </div>
  );
}