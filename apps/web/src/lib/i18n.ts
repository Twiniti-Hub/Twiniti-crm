import { useSyncExternalStore } from "react";
import { labelTranslations } from "./label-translations";

export const languages = { en: "English", fr: "Français", es: "Español", pt: "Português" } as const;
export type Language = keyof typeof languages;
export const languageStorageKey = "twiniti.interface-language";
const listeners = new Set<() => void>();
const validLanguage = (value: string | null): Language =>
  value && Object.hasOwn(languages, value) ? value as Language : "en";
function readLanguage(): Language {
  try { return validLanguage(localStorage.getItem(languageStorageKey)); } catch { return "en"; }
}
let language = readLanguage();
const notify = () => listeners.forEach((listener) => listener());
if (typeof window !== "undefined") window.addEventListener("storage", (event) => {
  if (event.key === languageStorageKey || event.key === null) {
    language = readLanguage();
    notify();
  }
});

export function setLanguage(value: string) {
  language = validLanguage(value);
  try { localStorage.setItem(languageStorageKey, language); } catch { /* Session-only when storage is disabled. */ }
  notify();
}

/** Subscribe without remounting forms, drawers or routes. English never follows the OS locale. */
export function useLanguage(): Language {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, () => language, () => "en");
}

/** Explicit UI labels only. Never pass record data, custom field labels, or API values here. */
export function translateLabel(english: string): string {
  if (language === "en") return english;
  return labelTranslations[english]?.[language] ?? english;
}
