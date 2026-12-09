# Zubayya Nowsin — Business Document Studio

A personal, local-first web app for creating quotations, invoices and payment
receipts in Bangla and English. Everything runs in your browser on your own
computer. Nothing is sent over the internet.

**Current build: version 1.0.1** (1.0.0 plus: header text can no longer overlap in PDF/JPG exports, smoother on phones, ready for GitHub Pages)

---

## 1. How to open the app (Windows)

1. Unzip `Business-Document-Studio.zip` to a permanent folder, for example
   `Documents\Business Document Studio`. Do not run it from inside the zip.
2. Double-click `index.html`. It opens in your default browser.
3. Use **Google Chrome** or **Microsoft Edge**, and always the same one: each
   browser keeps its own separate copy of your data.
4. The first time, a short setup wizard asks for your profile, an optional
   payment method and document preferences.

Tip: bookmark the page, or pin it, so you always open the same file.

No internet connection is needed. Fonts (Inter and Noto Sans Bengali) and all
libraries are inside the folder.

### Optional: install as an app (PWA)

Installing as a desktop app and the offline cache work only when the folder is
served from a web address (for example `http://localhost`). A developer can run
`npx serve .` inside the folder, open the address it prints and choose
*Install* in the browser's address bar. This is optional: the double-clicked
file already works offline.

### Phone and tablet: host it on GitHub Pages

Phones cannot open a double-clicked `index.html` from a zip. To use the app on
a phone or tablet, put this folder on a web address. GitHub Pages is free:

1. On github.com, create a new repository (for example `document-studio`).
   Choose **Public** (free GitHub Pages needs a public repository; it holds
   only the app's code, never your data).
2. Click **Add file → Upload files**, drag in everything that is *inside* this
   folder (index.html, css, js, dist, vendor, assets, manifest.webmanifest,
   service-worker.js, …), then **Commit changes**.
3. **Settings → Pages**: Source *Deploy from a branch*, branch `main`, folder
   `/ (root)`, **Save**. After a minute the address appears, like
   `https://your-name.github.io/document-studio/`.
4. Open that address in Chrome on the phone, then menu ⋮ → **Add to Home
   screen** / **Install app**. It then opens full screen and works offline.

Your documents are stored in each browser separately: data on the computer
does not appear on the phone by itself. Move it with **Backup → Download
backup** on one device and **Restore** on the other. To update the app later,
upload the new files over the old ones; open the app twice to get the new
version.

## 2. Where your data is stored

| What | Where |
| --- | --- |
| Clients, services, documents, payments, settings, activity log | **IndexedDB** in your browser (database `zubayya-bds`, schema version 1) |
| Sidebar collapsed/expanded, last used language | LocalStorage (small preferences only) |

* Data stays on this computer, in this browser profile.
* Clearing the browser's "site data / cookies and other site data", using a
  different browser, or moving to another computer means the data is not there.
  Use a backup to move it.
* The app asks the browser for *persistent storage* so Chrome/Edge does not
  delete data when the disk is nearly full. The status is shown on
  Backup & Restore.
* The left sidebar shows the storage status and how long ago you last backed up.

## 3. Backup and restore

Open **Backup & Restore** in the sidebar.

* **Export full backup** downloads one file such as
  `BDS-Backup-2026-12-09-1530.json` with every client, service, document,
  payment, setting and the activity log. Keep copies in Google Drive or
  OneDrive. The app reminds you (on the Overview and the Backup page) when your
  last backup is older than the number of days set in
  *Settings → Language & Documents* (7 by default).
* Each backup carries a **check value**. If the file is edited or damaged
  later, the app refuses it instead of loading wrong figures.
* **Import backup file** first checks the file: is it a Business Document
  Studio backup, which app and database version made it (backups from a newer
  version are refused; older ones are upgraded), the check value, no duplicate
  IDs or document numbers, every payment linked to an invoice, every receipt
  linked to a payment, valid amounts and dates. If anything is wrong, nothing is
  changed and the problems are listed.
* It then **compares the file with your current data** (new / same / different
  records for clients, services, documents, payments and settings). Importing a
  backup that is already loaded is recognised and changes nothing.
* You choose how to restore. **Nothing is ever overwritten without you
  choosing it:**
  * **Add new records only**: adds what is not here yet. Nothing you have now
    is changed or removed. A record that exists here with different content
    keeps your current version, a document whose number is already used here is
    skipped, and clients that look like ones you already have are pointed out.
    Number counters keep the higher value, so no number is ever given out
    twice.
  * **Replace all data**: downloads a backup of your current data first, then
    asks you to type `REPLACE`.
* Every restore runs as one step (if anything fails, nothing changes) and the
  stored record counts are checked afterwards.
* **Clear all data** offers a backup, then asks you to type `DELETE`.

## 4. Settings

| Tab | What it controls |
| --- | --- |
| Business Profile | Name, brand, title, description, contact details, address, logo, signature |
| Payment Settings | Bank, bKash, Nagad, Rocket and custom methods; enable/disable; order. Details are printed on a document only when you select that method for it |
| Design & Branding | A separate design for quotations, invoices and receipts, with a live A4 preview in English or Bangla (see section 5). **Reset to default** restores the original template at any time |
| Language & Documents | Default document language, Bangla or English digits in Bangla documents, Bangla title wording, currency, date format, validity and due days, backup reminder |
| Numbering | Prefix, format and digits for each document type, yearly restart |

Changing settings never changes documents that were already issued: each
issued document keeps a snapshot of the profile, client, payment details,
design and language it was issued with.

### Document numbers

Default formats: `QT-2026-001`, `INV-2026-001`, `RC-2026-001`.
Tokens you can use in a format: `{PREFIX}` `{YYYY}` `{YY}` `{MM}` `{SEQ}`.
A number is reserved when a document is first saved and is **never reused**,
even if that draft is deleted, so gaps in the sequence are normal.

## 5. Customising templates

Go to *Settings → Design & Branding* and pick Quotation, Invoice or Payment
Receipt at the top. Each type has its own template. The page on the right is
the real document engine drawing sample content, so it looks exactly like an
exported document; switch it between English and বাংলা.

| Group | Options |
| --- | --- |
| Colours and font | Primary, accent and text colour; Inter + Noto Sans Bengali, Noto Sans Bengali for everything, or the system font; body text Small / Normal / Large |
| Header and logo | Classic, Centered or Colour band; logo Small / Medium / Large; show or hide the logo, your professional title and each contact line (the logo and signature images themselves are uploaded in *Business Profile*) |
| Table layout | Lined, Striped, Bordered or Minimal; light or solid heading row; show or hide the serial-number and unit columns |
| Footer | Contact details, your own line (separate English and Bangla wording), or page number only |
| Signature | Show or hide; your own caption in English and Bangla |
| Page | A4 or Letter; top, right, bottom and left margins (8–30 mm) |
| Optional sections | Per type, e.g. project scope, timeline, milestones, payment terms, payment instructions, payment history, payment breakdown, client contact details |

"Apply to all types" copies the look to all three types (each keeps its own
optional sections).

**Saved design changes apply to drafts only.** A quotation marked as sent, an
issued invoice and every receipt keep the profile, client, payment details and
design they were issued with, so changing your logo, colours or address later
never changes a document a client already has. Documents issued before a new
template option existed show that option at its original look.

## 6. Clients, services and quotations

* **Clients** (*Library → Clients*): add, edit, search, archive. If a name,
  email or phone number already exists, the app offers to use the existing
  client instead of creating a duplicate. The *Quote* button on a client starts
  a quotation for them in their preferred language.
* **Services** (*Library → Services*): English and Bangla names, category,
  default description, unit and price. A service that has been used in a
  document cannot be deleted, only archived, so old documents stay accurate.
* **Quotations** (*Workspace → Quotations → New quotation*): the form is on the
  left and the A4 page on the right updates as you type (on a phone, switch
  between *Form* and *Preview*). Drafts save automatically once they have a
  client or an item; Ctrl+S also saves. The number (e.g. QT-2026-001) is given
  at the first save and never reused, even if the draft is deleted.
  * Pick a service from the library or type a custom line. Discounts can be a
    percentage or a fixed amount, per line and for the whole quotation. VAT is
    optional.
  * Switching between English and বাংলা changes the document labels,
    numerals, dates and the names of library services. New quotations start
    with the terms of your last quotation in the same language.
  * In a text box, start a line with "- " to make a bullet point.
  * *Mark as sent* locks the quotation and freezes the client, prices, design
    and payment details. *Approve* or *Reject* records the client's answer.
    *Reopen as draft* unlocks it again (same number).
  * *Convert to invoice* (approved quotations) creates a draft invoice with the
    same services, quantities, prices, discounts and VAT, and links the two.
  * *Preview & export*: Download PDF, Download JPG (chosen page), all pages as
    a ZIP of JPGs, or Print / Save as PDF for selectable text. See section 6c
    for resolution and quality.
    File names use the number and the client's name (client ID for Bangla
    names), e.g. `QT-2026-004-Nordic-Pixel-Studio.pdf`.

## 6b. Invoices, payments and receipts

* **Invoices** (*Workspace → Invoices*): *New invoice*, or *Convert to invoice*
  on an approved quotation (client, services, discounts and VAT are copied and
  the two are linked). The editor works like the quotation editor, with a due
  date and payment instructions.
  * *Issue invoice* locks it and freezes the client, prices, design and payment
    details. Status: **Unpaid**. *Mark as sent* changes it to **Sent**.
  * **Partially Paid**, **Paid** and **Overdue** are never typed in: they are
    calculated from the payment records and the due date, so the status and the
    outstanding balance are always right.
  * *Revise* reopens an issued invoice with the same number; a reason is
    required and kept in its history. It cannot be re-issued with a total
    below what has already been paid.
  * *Cancel* needs a reason and is only possible when no payments count on it.
    A cancelled invoice keeps its number.
* **Payments** (*Record payment* on an invoice, or *Payments & Receipts →
  Record payment*): amount (pre-filled with the balance), date, method,
  transaction ID, reference and a private note. Each payment is its own record
  (PAY-0001 …). Partial payments and any number of instalments are fine.
  * The amount cannot be more than the balance due, and the date cannot be in
    the future.
  * A transaction ID that is already recorded is refused, so the same payment
    can't be entered twice. A payment with the same amount, date and method as
    an earlier one asks for confirmation first.
  * **Correction:** a wrong payment is *reversed* with a reason. It stays in the
    history (struck through), stops counting, and its receipt is marked
    **Void**. Then record the correct payment.
* **Receipts** (RC-2026-001 …): created with the payment (tick box in the
  dialog) or later from the payment list, one per payment. A receipt shows the
  client, related invoice, this payment, earlier payments, total paid to date,
  remaining balance and the transaction reference. These figures are frozen when
  the receipt is made, so later payments never change an old receipt. You can
  switch its language and add a printed note; export as PDF or JPG like other
  documents.

## 6c. PDF and JPG export

* **Resolution:** *Print quality (300 dpi)* gives every A4 page as
  2480 × 3508 pixels; *Standard (150 dpi)* gives 1240 × 1754 pixels and smaller
  files. The choice is remembered.
* **PDF:** A4 (or Letter) pages, one sharp image per page, with the document
  number, project, client and your name in the file's properties. The browser
  draws every page with the built-in fonts, so Bangla conjuncts, vowel signs and
  numerals always look exactly like the preview. The text in this PDF cannot be
  selected; use *Print / Save as PDF* for a PDF with selectable text.
* **JPG:** one image per page on a white background, with the resolution saved
  in the file, so it prints at real A4 size. Multi-page documents: *Download
  JPG* saves the page you clicked; *Export all pages* saves a ZIP with
  `…-page-01.jpg`, `…-page-02.jpg` and so on.
* **Long documents:** pages break automatically between table rows and between
  paragraphs (a long paragraph is split between words). The table heading
  repeats on every page, later pages get a compact header with the number and
  "continued", and every page shows "Page 1 of 3" (পৃষ্ঠা ১ / ৩ in Bangla).
  The signature never stands alone on a page: if it does not fit, the section
  before it moves to the next page with it.

## 6d. Overview and Document History

* **Overview** shows, from your real data: quotations (and how many are
  waiting for a reply), issued invoices, paid / unpaid / partially paid
  invoices, overdue invoices, the total outstanding per currency, and the
  payments received this month. Click a figure to see those documents.
  **Needs attention** lists overdue invoices, invoices due within 3 days,
  quotations that expire soon or expired without an answer, approved
  quotations not yet invoiced, payments without a receipt, and a missing or old
  backup.
* **Document History** lists every quotation, invoice and receipt.
  * Search by number, client, project, service name, payment ID or transaction
    ID (Bangla works too).
  * Filter by type, status, client, date range, amount range and currency;
    sort by date, number, amount, client or last change; group by client or by
    month (each group shows its count and total).
  * Filters stay in the address, so after opening a document, *Back* returns to
    the same list.
  * **Trail** shows the whole job in one place: quotation → invoice →
    each payment (reversed ones marked) → its receipt, with dates, amounts and
    each document's history. Every item links to the document.

## 7. For developers

```
index.html            entry page (loads dist/app.js)
css/                  app styles (main, forms, dashboard, responsive); documents.css = document design system
assets/fonts/         Inter + Noto Sans Bengali (woff2, OFL licence)
js/app.js             shell, routes, boot
js/router.js          hash router with unsaved-change guard
js/database.js        IndexedDB access, versioned migrations, audit log
js/settings-data.js   settings with defaults merged in
js/defaults.js        factory defaults (profile, templates, numbering, starter services)
js/calculations.js    all money maths in minor units (paisa)
js/numbering.js       atomic, never-reused document numbers
js/status.js          quotation/invoice status rules
js/localization.js    Bangla/English dictionary, numerals, money and date formats
js/validation.js      form rules, safe file names
js/backup.js          backup export, validation, restore, clear
js/ui/                shared components: html templating, icons, fields, dialogs, toasts, searchable dropdown
js/modules/           pages: dashboard, history (Document History + trail), clients, services, quotations, invoices (document-editor.js is shared),
                      payments + receipts (payments.js, payment-dialog.js, payment-panel.js),
                      settings (tabs in settings/), setup wizard, backup page
js/clients-data.js, services-data.js, documents-data.js, payments-data.js   data rules for each record type
js/templates/         A4 document templates and the pagination engine (template-engine.js)
js/exports/           PDF, JPG, ZIP, print and the export dialog
js/preview/           online preview copy only (sample data, in-memory fallback)
vendor/               jsPDF, html-to-image, JSZip (export; loaded by index.html). html-to-image is patched
                      in one place (marked "BDS patch") so exported text keeps its exact font size
dist/app.js           bundled build of js/ — what index.html runs
tests/                unit tests (node --test)
tools/build.mjs       bundles js/ into dist/app.js and refreshes the service-worker file list
```

After changing anything in `js/`, rebuild (needs Node.js 18+):

```
npm install
npm run build      # or: npm run watch
npm test
```

## 8. Known limitations

* Data is per browser and per computer (see section 2). Back up regularly; a
  backup file is the only way to move data to another computer or browser.
* Browser storage is not encrypted and there is no login. Anyone who can use
  your Windows account and browser can open the app. Use a Windows password.
* Downloaded PDFs are page images, so their text cannot be selected or
  searched. Use *Print / Save as PDF* when you need selectable text.
* The PWA install and service-worker cache need the folder to be served from a
  web address; opening the file directly works offline but cannot be installed.
* Tested in Google Chrome on Linux (automated) with the same build that runs on
  Windows; Chrome and Edge are the supported browsers. Firefox and Safari are
  not tested.
* The online preview copy uses fictional sample data; printing is not
  available inside the preview window.

## 9. Tests

* `npm test`: unit tests for money maths, numbering, Bangla formatting,
  statuses, backup validation, the backup check value, merge planning and
  history filters.
* `e2e/phase1.mjs` … `e2e/phase5.mjs` (kept outside the app folder): browser
  tests that click through every workflow, export real PDF/JPG files and
  inspect them, and run backup and restore scenarios.
