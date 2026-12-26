# Progress

Read this first in a new session, and update it at the end of each phase.

- [x] **Phase 1: base** (this page describes it)
- [ ] Phase 2: templates, estimation, tooling ← next
- [ ] Phase 3: CRM, approvals, quotations, several jobs per order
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

## Next: Phase 2

Needed from the press before the formulas can be trusted:

1. Machine list with printable area, speed and setup waste
2. Paper and board sizes with current prices, and foil, lamination, binding and supplier prices
3. Two or three real cost sheets for each main product
4. Sample die lines and bag and cup constructions

Can start without them: template builder, quantity breaks, versions of an estimate, cost breakdown from the Rates page, layout
options per sheet size, tooling list with condition, owner and reservation.
