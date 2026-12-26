# Printing press system

Web app for a UAE printing press: quotations with costing (offset, flex, digital, packaging), job tracking,
stock, invoices, customer and supplier accounts, expenses, reports, and UAE e-invoice files.
English by default; the "العربية" link switches to Arabic (right to left) and is remembered per browser.

## Run

Needs Node.js 22.13 or later.

    npm ci
    npm start

Open http://localhost:3000. On first start the server log prints a setup code; the setup page asks for it
and creates the admin account.

To try it with invented data, run `npm run demo`. It uses its own folder, `data/demo`, and answers only on this computer.

| Variable | Meaning |
|---|---|
| `PORT` | Default `3000` |
| `DB_PATH` | Database file, default `data/press.db` |
| `FILES_DIR` | Uploaded files, default `files` next to the database |
| `SETUP_CODE` | Fixes the setup code instead of a random one per start |
| `TRUST_PROXY` | Set to `1` behind an HTTPS proxy. Needed for secure cookies and correct login throttling |

## Hosting

Data is one SQLite file plus a folder of uploaded files, so the host must offer a **persistent disk** and run **one** instance.
Serverless hosts lose the data. A `Dockerfile` is included: mount a volume at `/data`, serve it over HTTPS and
set `TRUST_PROXY=1`. A proxy in front must
allow uploads of 150 MB (nginx: `client_max_body_size 160m`). Download a backup regularly from Settings.

To restore, stop the app, unpack the backup `.tar` into the data folder (`press.db` and `files/`), delete any
`press.db-wal` and `press.db-shm` there, and start it again.

## Roles

Every person gets their own login. Staff are added in Settings; customer logins on the customer's page. There are 14 staff
roles, and an admin can change what each may do on the Permissions page. The standard list and the branch rules are in
[docs/WORKFLOWS_AND_PERMISSIONS.md](docs/WORKFLOWS_AND_PERMISSIONS.md).

## Pricing with product templates

1. Enter your machines, Rates and the Price list (Stock and buying).
2. Open **Product templates**, correct the examples to match your work, and approve them.
3. In an order, choose the product. The page compares papers, cuts, machines and quantities and shows where each cost comes from.
4. Every saved price is a version that later price changes never touch. Unusual ones need a technical check before the job starts.

Formulas and limits: `docs/ESTIMATION_FORMULAS.md`. The starting templates are examples, not your real waste or sizes.

## Leads, quotations and approvals

- **Leads** keeps everyone who may order; **Follow-ups** shows who to call today.
- An order can have several jobs with one quotation. Every quotation is a numbered version that never changes.
- The online link lets a customer read and accept a quotation without a login. It needs a system the customer can reach, so use HTTPS.
- Set how long quotations stay valid and the terms printed on them in Settings, and what needs a yes on **Approval rules**.

Details: [docs/WORKFLOWS_AND_PERMISSIONS.md](docs/WORKFLOWS_AND_PERMISSIONS.md).

## Artwork, job cards and the shop floor

1. Correct the examples under **Workflows** and **Quality checklists**, and enter speed and hours on each machine.
2. On a job press **Make the job card**, check the steps and release it.
3. Upload the artwork, check it and get the customer's yes. Printing cannot start before that.
4. Workers open **Shop floor** on a phone, or scan the QR code on the job ticket, and type what they made. The job moves on by itself.
5. **Production plan** shows each machine's days; report a broken machine under **Repairs** and the plan moves.

## Stock, buying, outside work and delivery

1. Add your racks under **Places in the store**. Reserve and issue material on the job's Stock tab; what is missing goes to **Purchase orders** with one button.
2. Prepare the order, press **Order now**, receive the goods in one or more parts, then enter the supplier invoice. A different amount needs a note.
3. **Send work outside** on a job gives one step or the whole job to another shop. Everything that left must come back as good, bad or lost.
4. Pack and print box labels on the Delivery tab, then plan the delivery. The driver opens it on a phone and types who took the goods.
5. Settings, tab Stock: reserve materials when a job starts. **Approval rules**: which orders and stock corrections need a yes.

Do not enter supplier invoices for goods or outside work again under Expenses; they are already in the supplier's account.

## Mockups, dies and planning

- Mockups: PNG, JPG, WebP or PDF, up to 100 MB each. Settings can raise this to 150 MB.
- Every die gets a number (`D-0001`). Entering a box size suggests existing dies within 1.5 cm per side; change that on the Dies page.
- For jobs without a job card, the plan takes the hours entered per stage and schedules the earliest due date first, one job at a time per stage.
  It warns about stock that has not arrived but does not delay the job for it.
- Commission is a percentage of the invoice before VAT, fixed when the invoice is issued and taken back if it is cancelled.

## How the money works

- A job starts as a quotation. The customer's yes locks its prices and starts production. Issuing the invoice locks its items.
- Sales count on the invoice date; materials count when issued from stock, at average cost.
- Cancelling an invoice creates credit note `CN-<invoice number>`; the order can then be changed and invoiced again.

## E-invoicing

The E-invoicing page builds UBL files in Peppol PINT AE format for invoices and full credit notes. It does not send
them: that goes through an Accredited Service Provider. Covered: AED, 5% VAT, UAE customers with a TRN.
Not covered: exports, zero-rated or exempt supplies, free zone transactions, partial credit notes, customers without a TRN.

Generated samples were checked against the PINT AE 2026.11 validation rules (from the `phive-rules-peppol-pint` 5.1.4
package) and the UBL 2.1 schema. `npm test` does not repeat that check, so redo it after changing `src/einvoice.js`.

## Code

- `public/calc.js`: costing formulas, shared by browser and server
- `public/i18n.js`: Arabic translations; the English text is the key
- `docs/`: requirements, architecture, database, formulas, tests, installation and progress. Start with [docs/PROGRESS.md](docs/PROGRESS.md)
- `src/`: one file per area. Money is stored in thousandths of a dirham.
- `npm test`: runs all tests
