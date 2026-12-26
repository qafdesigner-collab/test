# Progress

Read this first in a new session, and update it at the end of each phase.

- [x] **Phase 1: base**
- [x] **Phase 2: templates, estimation, tooling** (built and tested; formulas still to be confirmed with real cost sheets)
- [x] Phase 3: CRM, approvals, quotations, several jobs per order
- [x] Phase 4: artwork approval, workflows, job cards, scheduling, quality (step times are examples until the press enters its own)
- [ ] Phase 5: stock, purchasing, outsourcing, delivery ← next
- [ ] Phase 6: accounting, actual cost
- [ ] Phase 7: HR, payroll, commission
- [ ] Phase 8: portal, notifications, reports
- [ ] Phase 9: acceptance, training, installation

## Phase 1

Built: branches, departments, operations, machines, dated operation rates, fuller customers, suppliers and materials, contacts,
unit conversion, credit limit, CSV import and export, 14 roles with editable permissions, change log, home per role with
"To do now", job timeline with next-step button, search, "+ New", dark theme, phone menu, separate demo, automatic database upgrade.

Left out on purpose, with their phase: price lists and quantity tiers (2), several customer addresses (3), workstations, shifts and
maintenance (4), warehouses and racks (5), approval of rate changes (3), Excel files other than CSV (8).

Verified: `npm test` passes all 38 tests. In a browser: the main pages of 8 roles, English and Arabic, computer and phone width, no
errors and nothing wider than the screen; one job taken from new customer to paid using only buttons; one CSV import.

## Phase 2

Built: product templates with a builder (10 examples), saved versions and approval; estimator comparing papers, cuts, machines and
suppliers; up to 6 quantities; layout drawing; frozen cost sheets with versions and differences; technical check before the job starts;
price list with start dates; rates per machine, from a quantity, and stopping a rate; tooling with owner, condition, paper weight, use
and reservation; die suggestions that never choose by themselves; several materials issued per item; job ticket without costs.

Left out on purpose: folding signatures, odd-shape nesting, tooling files other than die lines (4), approval of rate changes (3).

Verified: `npm test` passes all 54 tests. A copy of a Phase 1 database upgraded with its old data unchanged. In a browser: the new
pages in English and Arabic, computer and phone width, no errors and nothing wider than the screen; live pricing including choosing a
die, quantity, sheet and typed cost; one job from new customer to paid using only buttons.
Not verified: prices against real cost sheets.

## Phase 3

Built: leads with stages, follow-ups, calls and visits with optional place and photo; salesman's own customers; several jobs in one order;
quotation versions with validity, terms, differences, sending, accepting some or all jobs, refusal and proof; online link; agreed prices locked;
approval rules for discount, profit, credit, cancelling and rates; repeat orders at today's rates; delivery addresses, customer PO,
delivery without our name; usual profit per customer.

Left out on purpose: partial deliveries and delivery notes (5), one invoice for several jobs, partial invoices and deposits on paper (6),
reminders and quotations sent by the system itself, customer login for quotations (8). Sending only records how the staff sent it.
A price list of fixed selling prices per customer is not built; each customer can have their own profit percentage.

Verified: `npm test` passes all 67 tests. A copy of a Phase 2 database upgraded with its old data unchanged, and its jobs still open, change and
invoice. In a browser: the new pages in English and Arabic, computer and phone width, no errors and nothing wider than the screen; one lead taken
to quotation, online answer, production, change and repeat order using only buttons.
Not verified: the online link over a real internet address, and the photo and place on a real phone.

## Phase 4

Built: artwork versions with checklist, customer answer by link or by staff, design queue; workflow builder with examples; job cards with release check,
QR code and printed steps; shop floor page with start, count, pause and finish; good and rejected pieces with reasons; rework; holds; quality checklists;
plan per job and per machine with holidays, urgent jobs and missing times; machine repairs and use.

Left out on purpose: operator skills, notes drawn on the picture, virus scan of uploads, camera scanning inside the app (a phone camera opens the QR code;
a USB scanner types into the box), repair cost in the accounts (6), packing and delivery papers (5), artwork answers inside the customer login (8).
Jobs without a card are planned separately and take no machine time. A clock left running overnight counts those minutes.

Verified: `npm test` passes all 81 tests. A copy of a Phase 3 database upgraded with its old data unchanged, and its jobs still open, change and invoice.
In a browser: the new pages in English and Arabic, computer and phone width, no errors and nothing wider than the screen; one job from draft card to
delivered using only buttons, including a broken machine that blocked the work; the QR code was read back and opened the right job.
Not verified: a real phone camera, a USB scanner, a printer, and the step times of a real press.

## Decisions

| Decision | Why |
|---|---|
| Keep Node.js and SQLite instead of Laravel and MySQL | The prompt says to preserve a working system. See ARCHITECTURE.md for when to change |
| One company per database, branches inside it | Simplest safe start |
| Branch limits cover jobs and invoices only | Stock and accounts per branch need Phases 5 and 6 |
| A job card is optional unless Workflows says otherwise | Running jobs and small jobs keep working as before |
| Migrations only add; the database is copied first | Safe to go back |

## Assumptions to confirm with the owner

- Quotations are valid for 30 days unless Settings says otherwise
- The manager is the approver in every rule; only the credit rule is on
- The order desk may record the customer's yes; the online link alone does not start a job
- Used credit = unpaid balance + approved work not yet invoiced, including VAT
- Commission is on the invoice amount. The master prompt proposes money collected instead; to be decided in Phase 7
- The standard permissions of each role

- Overhead is a percentage of materials and work
- Different ways of charging by the same machine or supplier add up

## Needed from the press before the prices can be trusted

1. Machine list with printable area, speed and setup waste
2. Paper and board sizes with current prices, and foil, lamination, binding and supplier prices
3. Two or three real cost sheets for each main product
4. Sample die lines and bag and cup constructions
5. Real setup time and speed of each step, and how many pieces quality looks at

Then someone who knows the work checks each product template, corrects it and approves it.

## Next: Phase 5

Warehouses and reservations, purchase requests and orders with partial receipt, offcuts, outsourced work, packing and delivery notes.
