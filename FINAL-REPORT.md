# Business Document Studio: final report (version 1.0.0)

Owner: Zubayya Nowsin · Build completed 9 December 2026 · Phases 01 to 05

## Summary

All five phases are built and tested. Every automated test passes, and nothing critical is known to be broken: 37/37 checks in Phase 1, 39/39 in Phase 2, 38/38 in Phase 3, 40/40 in Phase 4, 49/49 in Phase 5, and 10/10 unit tests. These results come from runs of the final build on 9 December 2026. The app is ready for your own day-to-day use on one computer, with these conditions:

- Make regular backups. Your data lives only in this browser.
- Use Chrome or Edge.
- Keep in mind the limitations listed below.

It is not a multi-user or cloud system, and the browser does not encrypt its storage.

## Completed features

**Foundation (Phase 01)**
- Runs offline on Windows: double-click `index.html`.
- English interface with a purple light theme. Works on desktop and mobile.
- Setup wizard.
- Business profile with logo and signature.
- Payment methods: bank, bKash, Nagad, Rocket and custom.
- Language and currency preferences.
- Document numbering. A number is never reused.
- Activity log and storage status.

**Clients, services, quotations (Phase 02)**
- Clients and services, with duplicate detection.
- Services have English and Bangla names.
- Quotation editor:
  - live A4 preview;
  - automatic totals with line and document discounts and VAT;
  - auto-save;
  - statuses: sent, approved, rejected, expired and converted.

**Invoices, payments, receipts (Phase 03)**
- Invoices can be created directly or converted from a quotation.
- Issued invoices are locked. Revise and cancel both need a reason.
- Paid, partially paid and overdue are calculated from the payment records.
- Payments can be partial or in instalments.
- Duplicate transaction IDs are refused.
- A wrong payment is reversed with a reason, never deleted.
- One receipt per payment, with its figures frozen.

**Templates, Bangla rendering, export (Phase 04)**
- Quotations, invoices and receipts each have their own design. You can change:
  - colours, font and text size;
  - header layout, logo size and title;
  - table style, heading row and columns;
  - footer line and signature caption;
  - margins, page size and optional sections.
- A live A4 preview shows the design in English or Bangla.
- Pages break automatically. Headings and page numbers repeat on every page, and the signature never stands alone on a page.
- PDF and JPG at 300 or 150 dpi. A ZIP gives one JPG per page.
- Print / Save as PDF gives selectable text.
- Sent and issued documents keep the design and profile they were issued with.

**History, backup, dashboard (Phase 05)**
- **Document History:**
  - search by number, client, project, service or transaction ID;
  - filters for type, status, client, dates, amount and currency;
  - sorting, and grouping by client or by month;
  - a trail page per job: quotation → invoice → payments → receipts.
- **Backup & Restore:**
  - each backup carries a check value;
  - full validation before anything changes;
  - comparison with your current data;
  - "add new records only" or "replace all" (safety backup first, then type REPLACE);
  - importing the same backup twice is recognised;
  - record counts are checked after each restore.
- **Overview:**
  - real counts and money figures;
  - payments received this month;
  - a "needs attention" list: overdue invoices, invoices due soon, quotations that expire or were approved, payments without receipts, backup reminder.

## Tested features

The browser tests click through the real app and check real files:

- **Every workflow:**
  - client → quotation → sent → approved → converted to an invoice;
  - issued invoice → partial and full payments → receipts → fully paid;
  - reversal and void receipt;
  - cancel and revise.
- **Exports:**
  - PDF page count, A4 size and file properties;
  - JPG at 2480 × 3508 pixels and 300 dpi on a white background;
  - ZIP with one JPG per page;
  - every exported page compared with the screen (they match);
  - a real export also ran from the double-clicked file (file://).
- **Bangla:**
  - long Bangla and mixed Bangla-English documents (3 pages each);
  - Bangla numerals, dates and money;
  - Bangla search.
  - Conjuncts and vowel signs were checked by eye in exported PDFs.
- **Frozen documents:** after the profile and design were changed, sent, issued and receipted documents stayed exactly as issued, while drafts updated.
- **Backup:** 9 scenarios, including:
  - a backup that is already loaded;
  - an edited file, a broken link, a newer version and a file that is not a backup;
  - merge, merging again, and replace with the typed confirmation and safety backup.
- **Mobile (390 px wide):** no sideways scrolling on the overview, history, trail and editors.

## Problems found and fixed during the build

- Exported text was about 9% smaller than the preview because of a bug in the image library. The library is patched in one marked place.
- Spacing was lost in exported PDFs.
- Bangla file names became "download". File names now use Latin letters, with the client ID when the name is in Bangla.
- The "continued" label could overflow the page.
- Dialogs stayed open after changing page.
- The receipt's confirmation box had no spacing.

## Known limitations

- Data is stored per browser and per computer. A backup file is the only way to move it.
- There is no login, and the browser does not encrypt its storage. Protect your Windows account with a password.
- Downloaded PDFs are page images: their text cannot be selected or searched. Use Print / Save as PDF for selectable text.
- Installing as an app (PWA) needs the folder to be served from a web address. Double-clicking works offline but cannot be installed.
- Tests ran in Google Chrome. Edge uses the same engine. Firefox and Safari are not tested.

## How to run

1. Unzip `Business-Document-Studio-Final.zip` into a permanent folder, for example `Documents\Business Document Studio`.
2. Double-click `index.html` and open it in Chrome or Edge. Always use the same browser.
3. Follow the setup wizard the first time.

## How to back up

1. Open **Backup & Restore**, then click **Export full backup**.
2. Keep the `.json` file in Google Drive or OneDrive. The app reminds you after 7 days; you can change this in Settings.
3. To restore, click **Import backup file**, check the comparison, then choose **Add new records only** or **Replace all data**.

## Files created

| Folder or file | What it is |
| --- | --- |
| `index.html`, `dist/app.js` | The app. `dist/app.js` is the bundled build of `js/`. |
| `js/` | Source code: data rules (`*-data.js`, `calculations.js`, `status.js`, `numbering.js`), storage (`database.js`), backup (`backup.js`, `backup-compare.js`), pages (`modules/`), document templates (`templates/`), PDF/JPG export (`exports/`), interface parts (`ui/`). |
| `css/` | App styles and the document design (`documents.css`). |
| `assets/fonts/` | Inter and Noto Sans Bengali (OFL licence). |
| `vendor/` | jsPDF, html-to-image (patched), JSZip. |
| `tests/core.test.js` | Unit tests (`npm test`). |
| `tools/build.mjs` | Build script. |
| `README.md` | Full user and developer guide. |
| `FINAL-REPORT.md` | This report. |


## Update 1.0.1 (2026-12-09)

- **Header overlap in PDF/JPG fixed.** When the exported page wrapped the professional title differently from the screen (seen on a Windows PC), the contact line was drawn over the second line. Cause: the image library fixed every box to its on-screen height. A second patch in `vendor/html-to-image.js` ("BDS patch 2") now lets text boxes grow, and the header CSS wraps long titles safely. Verified with a simulated wider wrap (overlap before, clean after) and the full suites: P1 37/37, P2 39/39, P3 38/38, P4 40/40 (exports match the screen), P5 49/49, unit 10/10.
- **Phones and tablets.** The editor no longer redraws the hidden A4 preview on every pause in typing on small screens (it draws when you open the Preview tab); the top bar uses a solid colour instead of a blur on small screens.
- **GitHub Pages / installable app.** Works from a sub-folder address; the install manifest and offline cache now load before the setup wizard; a missing file no longer stops the offline cache. Checked: served from `/document-studio/`, installable (no manifest errors), reopens offline.
