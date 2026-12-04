import { translateLabel as t, useLanguage } from "../lib/i18n";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { BoardSearchBar, KanbanBoard } from "../components/KanbanBoard";
import { BoardViewToolbar } from "../components/BoardViewToolbar";
import { api } from "../lib/api";
import { CanvasSurface } from "../components/CanvasSurface";
import { SearchField } from "../components/aicanvas/andromeda/components/SearchField";
import { CrmRecordTable } from "../components/CrmRecordTable";
import type { Me } from "../lib/me";

type PropertyDefinition = {
  id: string;
  objectType: "contact" | "company";
  internalName: string;
  label: string;
  dataType: string;
  fieldGroup: string | null;
  options: unknown[];
  searchable: boolean;
  required: boolean;
  archived: boolean;
};

type Contact = {
  id: string;
  email: string | null;
  phone: string | null;
  firstName: string | null;
  lastName: string | null;
  lifecycleStage: string | null;
  properties: Record<string, unknown>;
};

type ContactsMeta = {
  limit: number;
  page: number;
  total: number;
  pageCount: number;
};

type PropertyEditorState = {
  label: string;
  fieldGroup: string;
  dataType: string;
  searchable: boolean;
  required: boolean;
  archived: boolean;
  optionsText: string;
};

type PropertyDeletionImpact = {
  property: {
    id: string;
    label: string;
    internalName: string;
    archived: boolean;
  };
  contactsWithValue: number;
  historyEntries: number;
  references: {
    segments: number;
    forms: number;
    workflows: number;
    savedViews: number;
  };
};

const CORE_NAMES = new Set(["email", "phone", "firstname", "lastname", "lifecyclestage"]);
const PAGE_SIZE_OPTIONS = [25, 50, 100] as const;
const PROPERTY_DATA_TYPES = ["string", "number", "boolean", "date", "enum", "multi_enum", "json"] as const;

function optionListToText(options: unknown[]) {
  if (!Array.isArray(options) || options.length === 0) return "";
  return options
    .map((option) => {
      if (typeof option === "string") return option;
      if (option && typeof option === "object") {
        const value = (option as { value?: unknown }).value;
        const label = (option as { label?: unknown }).label;
        return String(value ?? label ?? "");
      }
      return String(option);
    })
    .filter(Boolean)
    .join(", ");
}

function parseOptions(optionsText: string) {
  return optionsText
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)
    .map((value) => ({ label: value, value }));
}

function getPropertyEditorState(definition: PropertyDefinition): PropertyEditorState {
  return {
    label: definition.label,
    fieldGroup: definition.fieldGroup ?? "",
    dataType: definition.dataType,
    searchable: definition.searchable,
    required: definition.required,
    archived: definition.archived,
    optionsText: optionListToText(definition.options)
  };
}

function getBadgeText(definition: PropertyDefinition) {
  const badges = [definition.dataType];
  if (definition.required) badges.push("Required");
  if (definition.searchable) badges.push("Searchable");
  if (definition.archived) badges.push("Archived");
  return badges;
}

function renderPropertyInput(
  field: PropertyDefinition,
  value: string,
  onChange: (nextValue: string) => void
) {
  const hasOptions = Array.isArray(field.options) && field.options.length > 0;
  if (field.dataType === "boolean") {
    return (
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{t("Not set")}</option>
        <option value="true">{t("True")}</option>
        <option value="false">{t("False")}</option>
      </select>
    );
  }
  if ((field.dataType === "enum" || field.dataType === "multi_enum") && hasOptions) {
    return (
      <>
        <select value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">{t("Not set")}</option>
          {field.options.map((option, index) => {
            const choice = typeof option === "string"
              ? { label: option, value: option }
              : {
                  label: String((option as { label?: unknown }).label ?? (option as { value?: unknown }).value ?? ""),
                  value: String((option as { value?: unknown }).value ?? (option as { label?: unknown }).label ?? "")
                };
            return (
              <option key={`${field.id}-${choice.value}-${index}`} value={choice.value}>
                {choice.label}
              </option>
            );
          })}
        </select>
        {field.dataType === "multi_enum" ? (
          <small className="muted">Multi-select values can be refined later from the property manager.</small>
        ) : null}
      </>
    );
  }
  if (field.dataType === "date") {
    return <input type="date" value={value} onChange={(e) => onChange(e.target.value)} />;
  }
  if (field.dataType === "json") {
    return (
      <textarea
        rows={4}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder='{"key":"value"}'
      />
    );
  }
  if (field.dataType === "number") {
    return <input type="number" value={value} onChange={(e) => onChange(e.target.value)} />;
  }
  return <input value={value} onChange={(e) => onChange(e.target.value)} />;
}

export function ContactsPage() {
  useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialQuery = searchParams.get("q")?.trim() ?? "";
  const isListView = searchParams.get("view") === "list";
  const createDialogRef = useRef<HTMLDialogElement>(null);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [definitions, setDefinitions] = useState<PropertyDefinition[]>([]);
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [lifecycleStage, setLifecycleStage] = useState("");
  const [customValues, setCustomValues] = useState<Record<string, string>>({});
  const [showAllCreateFields, setShowAllCreateFields] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pageSize, setPageSize] = useState<(typeof PAGE_SIZE_OPTIONS)[number]>(25);
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState<ContactsMeta | null>(null);
  const [searchInput, setSearchInput] = useState(initialQuery);
  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [boardSearchInput, setBoardSearchInput] = useState(initialQuery);
  const [boardSearchQuery, setBoardSearchQuery] = useState(initialQuery);
  const [boardRefreshKey, setBoardRefreshKey] = useState(0);
  const [boardViewId, setBoardViewId] = useState<string | null>(null);
  const [canManageShared, setCanManageShared] = useState(false);
  const [listLoading, setListLoading] = useState(isListView);
  const [listError, setListError] = useState<string | null>(null);
  const [showPropertyManager, setShowPropertyManager] = useState(
    () => typeof window !== "undefined" && window.location.hash === "#contact-property-manager"
  );
  const [propertySearch, setPropertySearch] = useState("");
  const [selectedPropertyId, setSelectedPropertyId] = useState<string | null>(null);
  const [propertyEditor, setPropertyEditor] = useState<PropertyEditorState | null>(null);
  const [propertyBusy, setPropertyBusy] = useState(false);
  const [propertyMessage, setPropertyMessage] = useState<string | null>(null);
  const [deleteImpact, setDeleteImpact] = useState<PropertyDeletionImpact | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [newProperty, setNewProperty] = useState({
    label: "",
    internalName: "",
    fieldGroup: "",
    dataType: "string",
    searchable: false,
    required: false,
    optionsText: ""
  });

  const customDefinitions = useMemo(
    () => definitions.filter((d) => !CORE_NAMES.has(d.internalName)),
    [definitions]
  );

  const createFields = useMemo(
    () => customDefinitions.filter((d) => !d.archived),
    [customDefinitions]
  );

  const visibleCreateFields = useMemo(
    () => (showAllCreateFields ? createFields : createFields.slice(0, 4)),
    [createFields, showAllCreateFields]
  );

  const listColumns = useMemo(
    () =>
      createFields
        .filter((d) => d.searchable || d.internalName === "jobtitle" || d.internalName === "job_title")
        .slice(0, 3),
    [createFields]
  );

  const filteredProperties = useMemo(() => {
    const query = propertySearch.trim().toLowerCase();
    if (!query) return customDefinitions;
    return customDefinitions.filter((definition) =>
      [definition.label, definition.internalName, definition.fieldGroup ?? ""]
        .some((value) => value.toLowerCase().includes(query))
    );
  }, [customDefinitions, propertySearch]);

  const selectedProperty = useMemo(
    () => customDefinitions.find((definition) => definition.id === selectedPropertyId) ?? null,
    [customDefinitions, selectedPropertyId]
  );

  async function loadProperties() {
    const propsRes = await api("/api/v1/properties?objectType=contact");
    const nextDefinitions = (propsRes.data ?? []) as PropertyDefinition[];
    setDefinitions(nextDefinitions);
    setSelectedPropertyId((current) => {
      const available = nextDefinitions.filter((definition) => !CORE_NAMES.has(definition.internalName));
      if (!available.length) return null;
      if (current && available.some((definition) => definition.id === current)) return current;
      return available[0].id;
    });
  }

  const listRequest = useRef(0);

  async function loadContacts(nextPage = page, nextPageSize = pageSize, nextQuery = searchQuery) {
    const requestId = ++listRequest.current;
    const params = new URLSearchParams({
      limit: String(nextPageSize),
      page: String(nextPage)
    });
    if (nextQuery.trim()) params.set("query", nextQuery.trim());
    const contactsRes = await api(`/api/v1/contacts?${params.toString()}`);
    if (requestId !== listRequest.current) return;
    setListError(null);
    setContacts((contactsRes.data ?? []) as Contact[]);
    setMeta((contactsRes.meta ?? null) as ContactsMeta | null);
  }

  async function refreshAfterMutation(nextPage = page, nextPageSize = pageSize, nextQuery = searchQuery) {
    await loadProperties();
    if (isListView) await loadContacts(nextPage, nextPageSize, nextQuery);
  }

  useEffect(() => {
    // Keep Contacts Kanban as light as Companies: only fetch property definitions
    // when the list needs columns, create dialog needs fields, or the manager is open.
    if (!isListView && !showPropertyManager) return;
    loadProperties().catch((err) => setError(err instanceof Error ? err.message : "Failed to load properties"));
  }, [isListView, showPropertyManager]);

  useEffect(() => {
    if (!isListView) return;
    let cancelled = false;
    setListLoading(true);
    setError(null);
    setListError(null);
    loadContacts()
      .catch((err) => {
        if (!cancelled) {
          const message = err instanceof Error ? err.message : "Failed to load contacts";
          setError(message);
          setListError(message);
        }
      })
      .finally(() => {
        if (!cancelled) setListLoading(false);
      });
    return () => {
      cancelled = true;
      listRequest.current += 1;
    };
  }, [page, pageSize, searchQuery, isListView]);

  useEffect(() => {
    const nextQuery = searchParams.get("q")?.trim() ?? "";
    setSearchInput(nextQuery);
    setSearchQuery(nextQuery);
    setBoardSearchInput(nextQuery);
    setBoardSearchQuery(nextQuery);
  }, [searchParams]);

  function syncQueryParam(nextQuery: string) {
    const params = new URLSearchParams(searchParams);
    const trimmed = nextQuery.trim();
    if (trimmed) params.set("q", trimmed);
    else params.delete("q");
    setSearchParams(params, { replace: true });
  }

  useEffect(() => {
    api("/api/v1/me")
      .then((res) => {
        const me = res.data as Me;
        setCanManageShared(me.role === "admin" || me.isSuperAdmin === true);
      })
      .catch(() => setCanManageShared(false));
  }, []);

  useEffect(() => {
    if (selectedProperty) {
      setPropertyEditor(getPropertyEditorState(selectedProperty));
    } else {
      setPropertyEditor(null);
    }
    setDeleteImpact(null);
  }, [selectedProperty]);

  async function onCreate(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const properties: Record<string, unknown> = {};
      for (const field of createFields) {
        const value = customValues[field.internalName];
        if (value != null && value !== "") properties[field.internalName] = value;
      }
      await api("/api/v1/contacts", {
        method: "POST",
        body: JSON.stringify({
          email,
          phone: phone || undefined,
          firstName: firstName || undefined,
          lastName: lastName || undefined,
          lifecycleStage: lifecycleStage || undefined,
          properties
        })
      });
      setEmail("");
      setPhone("");
      setFirstName("");
      setLastName("");
      setLifecycleStage("");
      setCustomValues({});
      createDialogRef.current?.close();
      setBoardRefreshKey((current) => current + 1);
      await refreshAfterMutation();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Create failed");
    } finally {
      setBusy(false);
    }
  }

  async function onCreateProperty(event: FormEvent) {
    event.preventDefault();
    setPropertyBusy(true);
    setPropertyMessage(null);
    setError(null);
    try {
      const res = await api("/api/v1/properties", {
        method: "POST",
        body: JSON.stringify({
          objectType: "contact",
          internalName: newProperty.internalName.trim(),
          label: newProperty.label.trim(),
          dataType: newProperty.dataType,
          fieldGroup: newProperty.fieldGroup.trim() || undefined,
          searchable: newProperty.searchable,
          required: newProperty.required,
          options: parseOptions(newProperty.optionsText)
        })
      });
      const created = res.data as PropertyDefinition;
      setNewProperty({
        label: "",
        internalName: "",
        fieldGroup: "",
        dataType: "string",
        searchable: false,
        required: false,
        optionsText: ""
      });
      setPropertyMessage(`Created ${created.label}.`);
      await refreshAfterMutation(1, pageSize, searchQuery);
      setSelectedPropertyId(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Property create failed");
    } finally {
      setPropertyBusy(false);
    }
  }

  async function onSaveProperty(event: FormEvent) {
    event.preventDefault();
    if (!selectedProperty || !propertyEditor) return;
    setPropertyBusy(true);
    setPropertyMessage(null);
    setError(null);
    try {
      await api(`/api/v1/properties/${selectedProperty.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          label: propertyEditor.label.trim(),
          fieldGroup: propertyEditor.fieldGroup.trim() || undefined,
          dataType: propertyEditor.dataType,
          searchable: propertyEditor.searchable,
          required: propertyEditor.required,
          archived: propertyEditor.archived,
          options: parseOptions(propertyEditor.optionsText)
        })
      });
      setPropertyMessage(`Updated ${propertyEditor.label}.`);
      await refreshAfterMutation(page, pageSize, searchQuery);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Property update failed");
    } finally {
      setPropertyBusy(false);
    }
  }

  async function onLoadDeleteImpact() {
    if (!selectedProperty) return;
    setDeleteBusy(true);
    setPropertyMessage(null);
    setError(null);
    try {
      const res = await api(`/api/v1/properties/${selectedProperty.id}/impact`);
      setDeleteImpact((res.data ?? null) as PropertyDeletionImpact | null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load delete impact");
    } finally {
      setDeleteBusy(false);
    }
  }

  async function onDeleteProperty() {
    if (!selectedProperty || !deleteImpact) return;
    setDeleteBusy(true);
    setPropertyMessage(null);
    setError(null);
    try {
      await api(`/api/v1/properties/${selectedProperty.id}`, {
        method: "DELETE"
      });
      setPropertyMessage(
        `Deleted ${deleteImpact.property.label} and removed values from ${deleteImpact.contactsWithValue} contacts.`
      );
      setDeleteImpact(null);
      await refreshAfterMutation(page, pageSize, searchQuery);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Property delete failed");
    } finally {
      setDeleteBusy(false);
    }
  }

  return (
    <>
      <header className="topbar topbar-wrap">
        <div>
          <p className="eyebrow">CRM</p>
          <h1>{t("Contacts")}</h1>
          <p className="muted page-intro">
            Kanban is the default board for lifecycle work. Switch to List when you need dense tabular browsing.
          </p>
        </div>
        <div className="topbar-actions">
          <div className="view-toggle" role="group" aria-label={t("Contacts view")}>
            <Link className={`secondary${!isListView ? " is-active" : ""}`} to="/contacts">{t("Kanban")}</Link>
            <Link className={`secondary${isListView ? " is-active" : ""}`} to="/contacts?view=list">{t("List")}</Link>
          </div>
          <button
            className="primary"
            type="button"
            onClick={() => {
              void loadProperties()
                .catch((err) => setError(err instanceof Error ? err.message : "Failed to load properties"))
                .finally(() => createDialogRef.current?.showModal());
            }}
          >{t("New contact")}</button>
          <button
            className="secondary"
            type="button"
            onClick={() => {
              setShowPropertyManager(true);
              window.location.hash = "contact-property-manager";
            }}
          >{t("Manage fields")}</button>
          <Link className="secondary" to="/import">{t("CSV import")}</Link>
        </div>
      </header>
      {error ? <div className="banner error">{error}</div> : null}
      {propertyMessage ? <div className="banner info">{propertyMessage}</div> : null}

      <dialog ref={createDialogRef} className="app-dialog">
        <form className="stack-form dialog-form" onSubmit={onCreate}>
          <div className="panel-heading">
            <div>
              <p className="eyebrow">{t("Create")}</p>
              <h3>{t("New contact")}</h3>
            </div>
            <button className="secondary" type="button" onClick={() => createDialogRef.current?.close()}>{t("Close")}</button>
          </div>
          <div className="form-row">
            <label>{t("Email")}<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </label>
            <label>{t("Phone")}<input value={phone} onChange={(e) => setPhone(e.target.value)} />
            </label>
            <label>{t("First name")}<input value={firstName} onChange={(e) => setFirstName(e.target.value)} />
            </label>
            <label>{t("Last name")}<input value={lastName} onChange={(e) => setLastName(e.target.value)} />
            </label>
            <label>{t("Lifecycle stage")}<input value={lifecycleStage} onChange={(e) => setLifecycleStage(e.target.value)} placeholder="lead" />
            </label>
          </div>

          {createFields.length > 0 ? (
            <section className="property-section">
              <div className="panel-heading">
                <div>
                  <p className="eyebrow">{t("Custom fields")}</p>
                  <h3>{t("Selected properties for quick entry")}</h3>
                </div>
                {createFields.length > 4 ? (
                  <button
                    className="secondary"
                    type="button"
                    onClick={() => setShowAllCreateFields((current) => !current)}
                  >
                    {showAllCreateFields ? t("Show fewer") : `Show all ${createFields.length}`}
                  </button>
                ) : null}
              </div>
              <div className="property-grid">
                {visibleCreateFields.map((field) => (
                  <label key={field.id} className="property-input-card">
                    <span className="property-input-head">
                      <span className="property-input-title">{field.label}</span>
                      <span className="property-code">{field.internalName}</span>
                    </span>
                    <span className="property-badges">
                      {getBadgeText(field).map((badge) => (
                        <span key={`${field.id}-${badge}`} className="property-badge">
                          {badge}
                        </span>
                      ))}
                    </span>
                    {renderPropertyInput(field, customValues[field.internalName] ?? "", (nextValue) =>
                      setCustomValues((prev) => ({ ...prev, [field.internalName]: nextValue }))
                    )}
                  </label>
                ))}
              </div>
            </section>
          ) : (
            <div className="banner info">No custom contact fields yet. Create one below when you are ready.</div>
          )}

          <button className="primary" type="submit" disabled={busy}>
            {busy ? t("Creating…") : t("Create contact")}
          </button>
        </form>
      </dialog>

      {!isListView ? (
        <>
          <BoardViewToolbar
            objectType="contact"
            selectedViewId={boardViewId}
            onViewChange={setBoardViewId}
            canManageShared={canManageShared}
          />
          <BoardSearchBar
            value={boardSearchInput}
            appliedValue={boardSearchQuery}
            onChange={setBoardSearchInput}
            onApply={() => {
              const nextQuery = boardSearchInput.trim();
              setBoardSearchQuery(nextQuery);
              syncQueryParam(nextQuery);
            }}
            onClear={() => {
              setBoardSearchInput("");
              setBoardSearchQuery("");
              syncQueryParam("");
            }}
          />
          <KanbanBoard
            objectType="contact"
            detailPath={(id) => `/contacts/${id}`}
            searchQuery={boardSearchQuery}
            refreshKey={boardRefreshKey}
            viewId={boardViewId}
          />
        </>
      ) : null}

      {isListView ? <div className="table-wrap">
        {listLoading ? <div className="banner info">{t("Loading contacts…")}</div> : null}
        <div className="topbar topbar-wrap">
          <label className="filter-field">{t("Filter by contact or company")}<div onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  setPage(1);
                  const nextQuery = searchInput.trim();
                  setSearchQuery(nextQuery);
                  syncQueryParam(nextQuery);
                }
              }}>
              <CanvasSurface><SearchField value={searchInput} onValueChange={setSearchInput} shortcut={null} ariaLabel={t("Search by name, email, phone, or company")} placeholder={t("Search by name, email, phone, or company")} /></CanvasSurface>
            </div>
          </label>
          <div className="toolbar-actions">
            <div className="muted">{t("Showing")}{" "}{contacts.length ? `${(page - 1) * pageSize + 1}-${(page - 1) * pageSize + contacts.length}` : "0"}{" "}{t("of")}{" "}{meta?.total ?? contacts.length}{" "}{t("contacts")}</div>
            <button
              className="secondary"
              type="button"
              onClick={() => {
                setPage(1);
                const nextQuery = searchInput.trim();
                setSearchQuery(nextQuery);
                syncQueryParam(nextQuery);
              }}
            >{t("Apply filter")}</button>
            <label className="compact-field">{t("Per page")}<select
                value={pageSize}
                onChange={(e) => {
                  const nextSize = Number(e.target.value) as (typeof PAGE_SIZE_OPTIONS)[number];
                  setPageSize(nextSize);
                  setPage(1);
                }}
              >
                {PAGE_SIZE_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="secondary"
              type="button"
              disabled={!searchInput && !searchQuery}
              onClick={() => {
                setSearchInput("");
                setSearchQuery("");
                setPage(1);
                syncQueryParam("");
              }}
            >{t("Clear")}</button>
          </div>
        </div>
        <CrmRecordTable key={`${page}-${pageSize}-${searchQuery}`} loading={listLoading} error={listError}
          columns={[{ key: "email", label: t("Email / contact") }, { key: "phone", label: t("Phone") }, { key: "name", label: t("Name") }, { key: "lifecycle", label: t("Lifecycle") }, ...listColumns.map((col) => ({ key: `custom-${col.internalName}`, label: col.label }))]}
          rows={contacts.map((contact) => ({
            id: contact.id, href: `/contacts/${contact.id}`,
            title: [contact.firstName, contact.lastName].filter(Boolean).join(" ") || contact.email || contact.phone || "Unnamed contact",
            email: contact.email || contact.phone || [contact.firstName, contact.lastName].filter(Boolean).join(" ") || "Unnamed contact",
            phone: contact.phone ?? "—", name: [contact.firstName, contact.lastName].filter(Boolean).join(" ") || "—", lifecycle: contact.lifecycleStage ?? "—",
            ...Object.fromEntries(listColumns.map((col) => [`custom-${col.internalName}`, String(contact.properties?.[col.internalName] ?? "—")])),
          }))}
          emptyTitle={searchQuery ? t("No matching contacts") : t("No contacts yet")}
          emptyDescription={searchQuery ? `No contacts match "${searchQuery}". Try another search or clear the filter.` : "Create a contact or import a CSV file to get started."}
        />
        <div className="topbar">
          <button className="secondary" type="button" disabled={page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))}>{t("Previous")}</button>
          <div className="muted">{t("Page")}{" "}{meta?.page ?? page}{" "}{t("of")}{" "}{meta?.pageCount ?? 1}
          </div>
          <button
            className="secondary"
            type="button"
            disabled={meta ? page >= meta.pageCount : contacts.length < pageSize}
            onClick={() => setPage((current) => current + 1)}
          >{t("Next")}</button>
        </div>
      </div> : null}

      {showPropertyManager ? (
      <section id="contact-property-manager" className="panel" style={{ marginTop: 18 }}>
        <div className="panel-heading">
          <div>
            <p className="eyebrow">{t("Property manager")}</p>
            <h3>{t("Refine contact field definitions")}</h3>
          </div>
          <button className="secondary" type="button" onClick={() => setShowPropertyManager(false)}>{t("Hide")}</button>
        </div>
        <p className="muted" style={{ marginTop: 0 }}>
          Edit labels, groups, field types, and archive stale fields without touching contact records.
        </p>
        <div className="manager-layout">
          <div className="manager-list">
            <label>{t("Find a field")}<input
                value={propertySearch}
                onChange={(e) => setPropertySearch(e.target.value)}
                placeholder={t("Search label, internal name, or group")}
              />
            </label>
            <div className="property-list">
              {filteredProperties.map((definition) => (
                <button
                  key={definition.id}
                  type="button"
                  className={`property-list-item${selectedPropertyId === definition.id ? " active" : ""}`}
                  onClick={() => setSelectedPropertyId(definition.id)}
                >
                  <span className="property-list-title">{definition.label}</span>
                  <span className="property-code">{definition.internalName}</span>
                  <span className="property-badges">
                    {getBadgeText(definition).map((badge) => (
                      <span key={`${definition.id}-list-${badge}`} className="property-badge">
                        {badge}
                      </span>
                    ))}
                  </span>
                </button>
              ))}
              {filteredProperties.length === 0 ? (
                <div className="muted">No contact properties match that filter.</div>
              ) : null}
            </div>
          </div>

          <div className="manager-editor">
            <form className="stack-form inset-form" onSubmit={onCreateProperty}>
              <div className="panel-heading">
                <div>
                  <p className="eyebrow">{t("Add field")}</p>
                  <h3>{t("New custom property")}</h3>
                </div>
              </div>
              <div className="form-row">
                <label>{t("Label")}<input
                    value={newProperty.label}
                    onChange={(e) => setNewProperty((prev) => ({ ...prev, label: e.target.value }))}
                    required
                  />
                </label>
                <label>{t("Internal name")}<input
                    value={newProperty.internalName}
                    onChange={(e) => setNewProperty((prev) => ({ ...prev, internalName: e.target.value }))}
                    required
                    placeholder="favorite_product"
                  />
                </label>
                <label>{t("Group")}<input
                    value={newProperty.fieldGroup}
                    onChange={(e) => setNewProperty((prev) => ({ ...prev, fieldGroup: e.target.value }))}
                    placeholder={t("Sales")}
                  />
                </label>
                <label>{t("Data type")}<select
                    value={newProperty.dataType}
                    onChange={(e) => setNewProperty((prev) => ({ ...prev, dataType: e.target.value }))}
                  >
                    {PROPERTY_DATA_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {type}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label>{t("Options")}<input
                  value={newProperty.optionsText}
                  onChange={(e) => setNewProperty((prev) => ({ ...prev, optionsText: e.target.value }))}
                  placeholder="One, Two, Three"
                />
              </label>
              <div className="checkbox-row">
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={newProperty.searchable}
                    onChange={(e) => setNewProperty((prev) => ({ ...prev, searchable: e.target.checked }))}
                  />{t("Searchable")}</label>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={newProperty.required}
                    onChange={(e) => setNewProperty((prev) => ({ ...prev, required: e.target.checked }))}
                  />{t("Required")}</label>
              </div>
              <button className="primary" type="submit" disabled={propertyBusy}>
                {propertyBusy ? t("Saving…") : t("Create field")}
              </button>
            </form>

            {selectedProperty && propertyEditor ? (
              <form className="stack-form inset-form" onSubmit={onSaveProperty}>
                <div className="panel-heading">
                  <div>
                    <p className="eyebrow">{t("Edit field")}</p>
                    <h3>{selectedProperty.label}</h3>
                  </div>
                  <span className="property-code">{selectedProperty.internalName}</span>
                </div>
                <div className="form-row">
                  <label>{t("Label")}<input
                      value={propertyEditor.label}
                      onChange={(e) => setPropertyEditor((prev) => (prev ? { ...prev, label: e.target.value } : prev))}
                      required
                    />
                  </label>
                  <label>{t("Group")}<input
                      value={propertyEditor.fieldGroup}
                      onChange={(e) => setPropertyEditor((prev) => (prev ? { ...prev, fieldGroup: e.target.value } : prev))}
                    />
                  </label>
                  <label>{t("Data type")}<select
                      value={propertyEditor.dataType}
                      onChange={(e) => setPropertyEditor((prev) => (prev ? { ...prev, dataType: e.target.value } : prev))}
                    >
                      {PROPERTY_DATA_TYPES.map((type) => (
                        <option key={`${selectedProperty.id}-${type}`} value={type}>
                          {type}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <label>{t("Options")}<input
                    value={propertyEditor.optionsText}
                    onChange={(e) => setPropertyEditor((prev) => (prev ? { ...prev, optionsText: e.target.value } : prev))}
                    placeholder="One, Two, Three"
                  />
                </label>
                <div className="checkbox-row">
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={propertyEditor.searchable}
                      onChange={(e) => setPropertyEditor((prev) => (prev ? { ...prev, searchable: e.target.checked } : prev))}
                    />{t("Searchable")}</label>
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={propertyEditor.required}
                      onChange={(e) => setPropertyEditor((prev) => (prev ? { ...prev, required: e.target.checked } : prev))}
                    />{t("Required")}</label>
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={propertyEditor.archived}
                      onChange={(e) => setPropertyEditor((prev) => (prev ? { ...prev, archived: e.target.checked } : prev))}
                    />{t("Archived")}</label>
                </div>
                <div className="banner warning">
                  Archive is the safe first step. Archived fields stay out of create flows and lists, but existing
                  contact records keep their data until an admin permanently deletes the field.
                </div>
                <button className="primary" type="submit" disabled={propertyBusy}>
                  {propertyBusy ? t("Saving…") : t("Update field")}
                </button>
                <section className="danger-panel">
                  <div className="panel-heading">
                    <div>
                      <p className="eyebrow">{t("Permanent delete")}</p>
                      <h3>{t("Remove this field and its contact data")}</h3>
                    </div>
                  </div>
                  <p className="muted danger-copy">
                    This is admin-only. It deletes the field definition and removes the stored value from every contact
                    in this organization. Property history is retained for audit review.
                  </p>
                  {deleteImpact ? (
                    <div className="danger-impact">
                      <div className="danger-stats">
                        <span>{deleteImpact.contactsWithValue}{" "}{t("contacts with a value")}</span>
                        <span>{deleteImpact.historyEntries}{" "}{t("history entries retained")}</span>
                        <span>{deleteImpact.references.segments}{" "}{t("segments reference it")}</span>
                        <span>{deleteImpact.references.forms}{" "}{t("forms reference it")}</span>
                        <span>{deleteImpact.references.workflows}{" "}{t("workflows reference it")}</span>
                        <span>{deleteImpact.references.savedViews}{" "}{t("saved views reference it")}</span>
                      </div>
                      <div className="row-actions">
                        <button className="secondary" type="button" onClick={() => setDeleteImpact(null)} disabled={deleteBusy}>{t("Cancel")}</button>
                        <button className="danger-button" type="button" onClick={onDeleteProperty} disabled={deleteBusy}>
                          {deleteBusy ? t("Deleting…") : t("Delete permanently")}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button className="secondary" type="button" onClick={onLoadDeleteImpact} disabled={deleteBusy}>
                      {deleteBusy ? t("Checking impact…") : t("Review delete impact")}
                    </button>
                  )}
                </section>
              </form>
            ) : (
              <div className="banner info">Select a field to edit its label, group, or visibility.</div>
            )}
          </div>
        </div>
      </section>
      ) : null}
    </>
  );
}
