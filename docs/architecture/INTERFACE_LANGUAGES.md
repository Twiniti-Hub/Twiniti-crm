# Interface languages

Revision 0.10.55.26 · TWI-1124

The signed-in CRM shell exposes a native language select at the top right of
the content area. English is the default even when the browser uses another
language. French (`fr`), Spanish (`es`) and Portuguese (`pt`) are supported.

`apps/web/src/lib/i18n.ts` owns a small external React store. Components call
`useLanguage()` to subscribe and `translateLabel(englishLabel)` at render time.
`label-translations.ts` contains English-keyed rows with all three translations;
missing keys retain the original English label. No network translation request,
dependency, premium component, server preference or database migration is needed.

The preference is stored in browser local storage as `twiniti.interface-language`.
Only the four supported values are accepted, including when another tab changes
the preference. Storage failures retain the preference for the current page
session. `useSyncExternalStore` updates subscribers without changing component
keys, reloading the page, or remounting routes, inputs or drawers. The shell and
portal-based record preview expose the selected `lang` to assistive technology.

## Translation boundary

Translate navigation, headings, buttons, built-in field labels, table headers,
control options, search prompts and accessible control names. Calendar month,
weekday and accessible date labels follow the language; date values, UTC report
bounds and numeric formatting rules are unchanged.

Never translate record names or values, workspace names, email/campaign bodies,
notes, custom property labels/options, saved board/lane names, server errors,
CSV header examples, API enums, URLs, credentials or other stored content. Keep
explicit option `value` attributes stable when translating option text. Public
marketing pages, sign-in/signup, authentication gates, help prose, explanatory
copy and external services retain their existing content. This is interface-label
localization, not automatic translation of all application text.

Static label descriptors such as sidebar links and help topic titles must be
translated at render time. Do not initialize translated constants at module
load, persist translated values or run translation over arbitrary DOM text.
Custom property labels from the API remain untouched even if they happen to
match a catalog key such as “Save”. New components must subscribe before any
conditional returns; memoized translated labels must depend on the language.

## Validation and rollback

Run `pnpm check`, `pnpm build`, and `pnpm test:canvas`. The browser suite tests all
three non-English languages, English reset/default, persistence, invalid values,
cross-tab updates, blocked storage, mobile layout, calendar controls, intact
form drafts and unmodified API option values and customer content. The local
fixture server explicitly disables real Hexclave credentials; this is UI
coverage and does not replace authenticated Development deployment smoke tests.

Rollback is a revert of this frontend change. The stored preference is harmless
to the previous application; no data backfill or schema rollback is needed.
