# Companies and Kanban boards

Revision 0.10.55.24 adds list search, responsive tables and **Preview** drawers.
See [Overview and record previews](overview.md) for keyboard controls.

Open **Companies** to work relationship stages on a Kanban board. Existing companies without a stage appear in **Unassigned**. New companies default to **Prospect**.

Use **Kanban** / **List** links to switch presentations. List keeps dense search across name and domain. Choose **New company** to create a record from a dialog. Select a company name (or card) to view its detail page, lifecycle stage, and associated contacts.

On the board, drag cards between stages or use **Move to…**. Moves use optimistic concurrency and write property history. CSV import remains available from the header; imported company names continue to match or create associations during contact import.
## Website visits

When the Web Visitors module identifies a company but cannot safely resolve a person, Loop records the visit on the company profile. The **Web Visitors** section shows the unique visit count, first/last visit dates, and the latest visit history.

If a person is safely resolved to a contact, the visit belongs to that contact instead and is not counted again on the company.
