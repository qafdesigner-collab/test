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

| Variable | Meaning |
|---|---|
| `PORT` | Default `3000` |
| `DB_PATH` | Database file, default `data/press.db` |
| `SETUP_CODE` | Fixes the setup code instead of a random one per start |
| `TRUST_PROXY` | Set to `1` behind an HTTPS proxy. Needed for secure cookies and correct login throttling |

## Hosting

All data is in one SQLite file, so the host must offer a **persistent disk** and run **one** instance.
Serverless hosts lose the data. A `Dockerfile` is included: mount a volume at `/data`, serve it over HTTPS and
set `TRUST_PROXY=1`. Download a backup regularly from Settings.

## Roles

- **Admin**: everything, including reports, settings, users, cancelling invoices and voiding payments.
- **Office and accounts**: orders, customers, invoices, payments, stock, expenses.
- **Production**: jobs, stages, job tickets and stock quantities. No prices.

## How the money works

- An order starts as a quotation. Approving it starts production. Issuing the invoice locks its items.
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
- `src/`: one file per area. Money is stored in thousandths of a dirham.
- `npm test`: runs all tests
