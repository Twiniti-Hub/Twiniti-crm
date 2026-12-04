import { translateLabel as t, useLanguage } from "../lib/i18n";
import { Link, useParams } from "react-router";
import { useEffect, useState } from "react";
import { api } from "../lib/api";

type CompanyContact = {
  id: string;
  email: string | null;
  phone: string | null;
  firstName: string | null;
  lastName: string | null;
  lifecycleStage: string | null;
};

type CompanyDetail = {
  id: string;
  name: string;
  domain: string | null;
  industry: string | null;
  lifecycleStage?: string | null;
  properties: Record<string, unknown>;
  contacts: CompanyContact[];
  webVisitors?: { visitCount: number; firstVisitedAt: string | null; lastVisitedAt: string | null };
};

type WebVisit = { id: string; occurredAt: string; payload: { capturedUrl?: string; referrer?: string | null; timePrecision?: string } };

export function CompanyDetailPage() {
  useLanguage();
  const { id } = useParams<{ id: string }>();
  const [company, setCompany] = useState<CompanyDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [webVisits, setWebVisits] = useState<WebVisit[]>([]);

  useEffect(() => {
    if (!id) return;
    void Promise.all([api(`/api/v1/companies/${id}`), api(`/api/v1/companies/${id}/web-visits`)])
      .then(([companyRes, visitsRes]) => { setCompany(companyRes.data as CompanyDetail); setWebVisits((visitsRes.data ?? []) as WebVisit[]); })
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load company"));
  }, [id]);

  if (!company && !error) {
    return <div className="banner info">{t("Loading company…")}</div>;
  }

  return (
    <>
      <header className="topbar">
        <div>
          <p className="eyebrow">CRM</p>
          <h1>{company?.name ?? t("Company")}</h1>
        </div>
        <Link className="quiet" to="/companies">{t("Back to companies")}</Link>
      </header>
      {error ? <div className="banner error">{error}</div> : null}
      {company ? (
        <>
          <section className="panel">
            <p className="eyebrow">{t("Company details")}</p>
            <div className="table-wrap">
              <table>
                <tbody>
                  <tr>
                    <th>{t("Name")}</th>
                    <td>{company.name}</td>
                  </tr>
                  <tr>
                    <th>{t("Domain")}</th>
                    <td>{company.domain ?? "—"}</td>
                  </tr>
                  <tr>
                    <th>{t("Industry")}</th>
                    <td>{company.industry ?? "—"}</td>
                  </tr>
                  <tr>
                    <th>{t("Lifecycle stage")}</th>
                    <td>{company.lifecycleStage ?? "—"}</td>
                  </tr>
                  {Object.entries(company.properties ?? {}).map(([key, value]) => (
                    <tr key={key}>
                      <th>{key}</th>
                      <td>{value == null || value === "" ? "—" : String(value)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="panel" style={{ marginTop: 16 }}>
            <p className="eyebrow">Web Visitors</p>
            <h3>{t("Website visits:")}{" "}{company.webVisitors?.visitCount ?? 0}</h3>
            <p className="muted">{t("First visit:")}{" "}{company.webVisitors?.firstVisitedAt ? new Date(company.webVisitors.firstVisitedAt).toLocaleString() : "—"}
              {" · "}{t("Last visit:")}{" "}{company.webVisitors?.lastVisitedAt ? new Date(company.webVisitors.lastVisitedAt).toLocaleString() : "—"}
            </p>
            {webVisits.length ? (
              <div className="table-wrap"><table><thead><tr><th>{t("Visited")}</th><th>{t("Page")}</th><th>{t("Referrer")}</th></tr></thead><tbody>
                {webVisits.map((visit) => <tr key={visit.id}><td>{visit.payload.timePrecision === "date" ? new Date(visit.occurredAt).toLocaleDateString() : new Date(visit.occurredAt).toLocaleString()}</td><td>{visit.payload.capturedUrl ?? "—"}</td><td>{visit.payload.referrer ?? "—"}</td></tr>)}
              </tbody></table></div>
            ) : <p className="muted">No website visits recorded.</p>}
          </section>

          <section className="panel" style={{ marginTop: 16 }}>
            <p className="eyebrow">{t("Associated contacts")}</p>
            <h3>{t("Contacts at this company")}</h3>
            {company.contacts.length === 0 ? (
              <p className="muted">No contacts are associated with this company yet.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>{t("Email")}</th>
                      <th>{t("Name")}</th>
                      <th>{t("Phone")}</th>
                      <th>{t("Lifecycle")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {company.contacts.map((contact) => (
                      <tr key={contact.id}>
                        <td>
                          <Link to={`/contacts/${contact.id}`}>{contact.email ?? contact.phone ?? t("Unnamed contact")}</Link>
                        </td>
                        <td>{[contact.firstName, contact.lastName].filter(Boolean).join(" ") || "—"}</td>
                        <td>{contact.phone ?? "—"}</td>
                        <td>{contact.lifecycleStage ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : null}
    </>
  );
}
