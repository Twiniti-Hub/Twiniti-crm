# Free AI Canvas integration — revision 0.10.55.24

Review follow-up 0.10.55.25: month buttons update the calendar's focused day
(clamped to the destination month), and successful list loads clear stale
errors even outside the list effect. Regression coverage includes keyboard
month changes and creation after a failed list request. Source files use UTF-8.

Linear: TWI-1122. Targets Development through a bot-authored PR; Production is
a separate promotion. Package version remains 0.10.55. Database classification:
none. Rollback: revert this feature commit and rebuild API/web together.

## Source and installation

The eight free Andromeda Legacy components were selected with the AI Canvas MCP
and downloaded from its authenticated registry on 2 December 2026. This project
has no shadcn components.json, so the editable registry files and their complete
support graph were installed manually into `apps/web/src/components/aicanvas`
and `components/icons`. The account key is installation-only and is not stored
in the repository or needed at runtime. No Pro, Premium, Brain or paid icon
packages are included. Upstream: https://aicanvas.me/design-systems/andromeda.

Primary components: StatTile, TrendChart, DataTable, Drawer, SearchField,
DateRangePicker, EmptyState and ProgressBar. Supporting components: Card,
CornerMarkers, IconButton, Tooltip and SegmentedControl; shared tokens,
motion/responsive/theme helpers and line icons. Dependencies are locked in pnpm.
Use the MCP prop tables and validate_usage when changing integration files.
The compound Drawer/EmptyState exports are checked against their TypeScript source.

## Application integration

- `CanvasSurface` applies the existing light Precision Stark palette and a
  reduced-motion provider. The app deliberately remains light under dark OS
  preference, as required by APPLICATION_THEME.md; the upstream dark tokens
  remain available. No app-wide dark mode was introduced.
- Tailwind v4 utilities scan only the vendored components. No preflight/reset
  is imported. `canvas.css` scopes app adaptations to `.canvas-ui`, including
  portalled drawers. Public landing presentation is unchanged.
- Local upstream adaptations: application/system fonts instead of an additional
  font download, minimum 14px small text tokens, reduced-motion count-up behavior,
  a scoped class on the drawer portal, and chart endpoint padding to prevent
  clipped date labels. Keep adaptations centralized.
- Overview retains all-time live totals. The chart module is loaded lazily.
  No invented deltas or cumulative history is displayed.
- List pages retain existing server search, pagination and custom columns.
  DataTable has explicit real rows/columns (never upstream demonstration data).
  Direct record links remain links; Preview opens a focus-trapped, Escape-dismissable
  drawer with fields already returned by the authorized list request. Stale list
  responses are fenced so an earlier search cannot overwrite a newer result.
- Import progress uses `(imported + updated + failed) / (total || queued)`;
  failure is a processed row, not a successful import. Unknown totals show text.

## Reporting contract

`GET /api/v1/reports/contact-growth?start=YYYY-MM-DD&end=YYYY-MM-DD` uses the
existing auth/license middleware and actor workspace. Agents require
`reports:read`. The query ignores caller-supplied organization IDs. Start and
end are inclusive UTC calendar dates, ordered and at most 366 days apart
inclusive. Invalid dates/ranges return 400 before querying.

SQL aggregates in the database with an explicit organization predicate and
half-open UTC timestamp boundaries. Archived and merged contacts are excluded;
missing days are returned as zero. These are currently active contacts grouped
by their Loop creation time, not an immutable acquisition ledger. Imports are
counted by their stored Loop creation date. No migration or backfill is needed.

## Validation and release

- `pnpm --filter @twiniti/web typecheck` and `pnpm --filter @twiniti/api typecheck`
- `pnpm --filter @twiniti/api test` and `pnpm --filter @twiniti/web test`
- `pnpm --filter @twiniti/web build`
- `pnpm test:canvas` (install Chromium first with `pnpm exec playwright install chromium`)
- `pnpm policy:check` and `pnpm policy:db-chain`

The browser suite uses local fixture responses and real page components at
1280px and 320px. Its separate Vite HTML entry in `apps/web/tests` is not a
production build input and does not change application authentication. It is
not a substitute for authenticated Development smoke after merge. Record final
test results, PR SHA and subsequent deploy evidence in Linear.
