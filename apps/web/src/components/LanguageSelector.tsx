import { languages, setLanguage, translateLabel as t, useLanguage } from "../lib/i18n";
import { useId } from "react";

export function LanguageSelector() {
  const language = useLanguage();
  const id = useId();
  return <div className="interface-toolbar" lang={language}>
    <div className="interface-language">
      <label htmlFor={id}>{t("Language")}</label>
      <select id={id} value={language} onChange={(event) => setLanguage(event.target.value)}>
        {Object.entries(languages).map(([code, name]) => <option key={code} value={code} lang={code}>{name}</option>)}
      </select>
    </div>
  </div>;
}
