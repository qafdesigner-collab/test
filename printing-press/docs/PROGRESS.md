# Progress

Read this first in a new session, and update it at the end of each phase.

- [x] **Phase 1: base**
- [x] **Phase 2: templates, estimation, tooling** (built and tested; formulas still to be confirmed with real cost sheets)
- [ ] Phase 3: CRM, approvals, quotations, several jobs per order ← next
- [ ] Phase 4: design approval, workflows, job cards, scheduling, quality
- [ ] Phase 5: stock, purchasing, outsourcing, delivery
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

## Decisions

| Decision | Why |
|---|---|
| Keep Node.js and SQLite instead of Laravel and MySQL | The prompt says to preserve a working system. See ARCHITECTURE.md for when to change |
| One company per database, branches inside it | Simplest safe start |
| Branch limits cover jobs and invoices only | Stock and accounts per branch need Phases 5 and 6 |
| Migrations only add; the database is copied first | Safe to go back |

## Assumptions to confirm with the owner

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

Then someone who knows the work checks each product template, corrects it and approves it.

## Next: Phase 3

Leads, visits and follow-ups; several customer addresses; approval chains (discount, credit, rate changes); quotation versions with
expiry, sent and accepted; several jobs per order.
