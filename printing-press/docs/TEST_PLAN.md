# Tests

Run `npm test`. It uses databases in memory and temporary folders, never `data/press.db`.

| File | Covers |
|---|---|
| `test/calc.test.js` | Numbers, layouts, all costing formulas |
| `test/app.test.js` | Setup, order to invoice, tax, ledgers, stock cost, profit, backup, login protection |
| `test/press.test.js` | Mockups, dies, customer login, salesman, plan, commission |
| `test/phase1.test.js` | Upgrade from version 2, branch limits, permissions, machines, rates, units, credit limit, CSV, change log, next step |
| `test/estimate.test.js` | Safe formulas, layouts, waste, tiers, rolls, estimator rules |
| `test/phase2.test.js` | Templates, estimates and versions, checks, dies, price list, permissions, several materials |
| `test/phase3.test.js` | Several jobs per order, quotation versions, online link, approvals, credit, repeat orders, leads, files, permissions, upgrade from version 4 |
| `test/phase4.test.js` | Artwork versions, link and approval, workflows, job card release, order of steps, split counts and rejected pieces, quality checks and rework, holds, machine plan, repairs, permissions, upgrade from version 5 |
| `test/phase5.test.js` | Reserve, issue and return with many requests at once, places, customer's material, buying from request to invoice and return, approvals, leftovers, outside work in parts, deliveries in parts, complaints, driver, upgrade from version 6 |
| `test/phase6.test.js` | Part, joint and extra invoices, credit notes, double clicks, payments and advances, VAT on purchases and new rates, entries by hand, bank comparison, closed months, machines, cost and profit of a job, reports, permissions and branches, 120 mixed actions, upgrade from version 7 |
| `test/phase7.test.js` | Who sees staff files, papers and payslips; private change log; times, night shift, corrections, import; leave; every part of the pay; end of service; commission with part payments, credit, cancelling, split and lowest profit; payroll approval, lock, books, payment and cancelling |
| `test/phase8.test.js` | Customer login: another customer, a login without prices and every inside page refused; answers, requests, files, complaints; alerts per person, closing by themselves; email with refusals, broken lines and restart; WhatsApp imitation; consent; no passwords in the database; every report against its parts and the books; CSV permission; saved views; keys and limits |
| `test/einvoice.test.js` | E-invoice files. Not the official validator, see README |
| `test/i18n.test.js` | Every text on screen has an Arabic version |

By hand after each phase: start `npm run demo`, open the main pages of each role in a browser in English and Arabic, on a
computer and at phone width, take one job from new customer to paid using only buttons, and look for browser errors.

Not covered: a long day with many people working at the same time, real phones and tablets, printers, a real mail or WhatsApp account, and restoring a backup as an automatic test (done once by hand for version 2).
