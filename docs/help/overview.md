# Overview and record previews — revision 0.10.55.24

Revision 0.10.55.25: after using the previous/next month buttons, Tab reaches a
day in the displayed calendar. If a list request fails, a successful record
creation refreshes and restores the list without requiring a view change.

Overview shows all-time totals for contacts, active segments and campaigns.
The Contact growth chart below shows currently active contacts by the date
they were created in Loop. Archived and merged contacts are excluded.

Select the date control, then choose a start and end day. Dates are inclusive
and the report uses UTC days; choose at most 366 days. This selection changes
the chart only, not the all-time totals. Switch between area and bar charts or
expand **View chart data as a table**. An empty period shows guidance rather
than demonstration data. Imports count by their stored Loop creation date.

In **Contacts** or **Companies**, choose **List**, type into search and press
Enter or **Apply filter**. **Clear** restores the unfiltered list. Pagination
still operates on your workspace's server-side results.

Use **Preview** or activate a table row with Enter/Space to open a side panel.
The preview shows the fields from that list. Choose **Open full record** for
activity and editing, or use the record's existing link directly. Close the
preview with **Close preview** or Escape; keyboard focus returns to its opener.
On smaller screens, additional fields are available from the row information
control and the preview panel.

During a CSV import, **Rows processed** reflects imported, updated and failed
rows out of the known total. A 100% bar means processing finished, not that every
row succeeded: review the counts and failed rows below. If totals are not yet
available, Loop shows a waiting message instead of estimating progress.
