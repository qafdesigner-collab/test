# Architecture

One Node.js program (22.13 or later) with Express 5 and one SQLite database file. Pages are made on the server; a small
script in the browser adds the live price, uploads, tabs and menu. Four runtime packages: `express`, `busboy`, `qrcode-generator` and `nodemailer`.

## Why not Laravel and MySQL

The master prompt recommends them, but also says to keep a working system. This one already works, so it stays.

- Gained: nothing is rebuilt, one file to back up, cheap to host.
- Given up: one server only, one writer at a time, no ready-made Laravel packages. PHP-only shared hosting (cPanel) will not run it unless the host offers Node.js.
- Change this when: several servers or companies must share one database, or many people saving at the same time slows it down. Measure first. Then move to PostgreSQL or MySQL before the press depends on more than one server.

## Files

| File | Job |
|---|---|
| `server.js`, `src/app.js` | Start, security headers, change log, connects all pages |
| `src/db.js`, `src/migrations.js` | Database, upgrades, recording of changes |
| `src/util.js` | Roles, permissions (`need`, `can`), job limits (`jobScope`), input checks |
| `src/auth.js` | Login and sessions |
| `src/home.js` | Home per role, search, `nextStep` (what each person does next on a job) |
| `src/masters.js` | Machines, operations, departments, branches, rates, units, CSV, change log page |
| `src/jobs.js` | Rules shared by job pages: who may open a job, what is locked, orders with several jobs |
| `src/quotations.js`, `src/approvals.js` | Order page, quotation versions, online link; approval rules and requests |
| `src/crm.js` | Leads, follow-ups, visits, a salesman's customers |
| `src/work.js` | Rules of the job card: order of steps, counting, quality, holds. The only place that changes a step |
| `src/schedule.js` | Puts steps on machines and days. No database writes |
| `src/floor.js`, `src/workflows.js`, `src/repairs.js` | Job card and shop floor pages; workflows and checklists; machine repairs |
| `src/artwork.js` | Artwork versions, check, customer answer, design queue |
| `src/orders.js`, `src/plan.js`, `src/designs.js`, `src/files.js` | Orders, invoices, planning, mockups, dies, uploads |
| `src/stock.js`, `src/offcuts.js`, `src/purchasing.js` | Stock movements, reservations, places; leftovers; buying and supplier invoices |
| `src/outwork.js`, `src/delivery.js` | Work at other shops; packing, deliveries, complaints |
| `src/portal.js`, `src/inbox.js` | Everything a customer sees after login; the conversation with a customer |
| `src/notices.js` | Alerts for staff: `scan` compares what is wrong now with what is already on the list |
| `src/messages.js`, `src/post.js` | Texts to customers, automatic messages, outbox pages; the actual sending |
| `src/reports.js`, `src/dashboard.js`, `src/charts.js` | Reports, saved views, CSV; dashboard; charts drawn on the server |
| `src/api.js` | Read-only lists for other programs, with keys |
| `src/lang.js` | The language of the current request, or of one message |
| `src/commission.js` | Commission rules, targets, what each invoice is worth for a salesman, fixed months |
| `src/staff.js`, `src/attendance.js` | Staff files and documents; times, leave, overtime, shifts, "My work" |
| `src/pay.js`, `src/payroll.js` | Working out one person's pay without saving; payroll, rules, advances, payslips |
| `src/parties.js`, `src/sales.js`, `src/admin.js`, `src/einvoice.js` | Customers and suppliers, commission, settings, e-invoice |
| `src/ledger.js`, `src/books.js` | What each record writes to the books; the accountant's pages and reports |
| `src/invoices.js`, `src/payments.js`, `src/settle.js` | Invoices and credit notes; payments and expenses; which payment covers which invoice |
| `src/profit.js` | Planned and real cost of a job |
| `src/formula.js`, `src/estimate.js` | Safe formulas and the estimator. No database, so easy to test |
| `src/templates.js`, `src/quotes.js` | Product templates; pricing pages, cost sheets, technical check |
| `public/calc.js` | Quick price formulas, the same file in the browser and on the server |

## Rules in the code

- Every page checks permission on the server. Lists of jobs go through `jobScope`, single jobs through `visible`.
- Prices of a job change only through `unlocked`. Only `accept` in `quotations.js` records a customer's yes, and only `start` begins the work.
- Only `/q/<key>` and `/a/<key>` show data without a login: the frozen quotation, and one artwork version. Nothing else can be reached from them.
- The status of a job with a released card is set only by `sync` in `work.js`.
- Stock is the sum of `moves` and never typed. It leaves only through `takeOut`, which refuses more than a place holds; jobs take it through `useStock`, which also protects what other jobs reserved.
- Outside work on a step counts through `act` in `work.js`, like our own work. A step that is outside cannot be counted anywhere else.
- What may still be delivered is worked out by `countsOf` in `delivery.js` each time, inside the same transaction as the save.
- A record that changes money has an entry in `POSTS` in `ledger.js`. `db.insert` and `db.update` write it to the books in the same transaction, so never use a raw `db.run` for these tables. A record can have each entry only once, and the database refuses to change or delete entries.
- Tables with staff data are listed in `PRIVATE` in `db.js`, so that the change log hides their values and the form that was sent. Add every new one there.
- What a payroll uses gets its `run_id`; only rows without one can be used. `paidMonth` stops changes to days a payroll has used.
- What is left to invoice comes only from `leftOf`, what is still owed only from `settle`.
- Money is a whole number of thousandths. Rates per unit are millionths.
- A customer login reaches only `/portal`, its own uploads and what `theirs` in `files.js` allows. Every query there has the customer in it. Pages with amounts go through `paid`.
- `server.js` calls `app.locals.tick` every minute: look for alerts, prepare automatic messages, send what waits. It may stop at any moment: a message is marked `sending` first, and one found in that state at the next start becomes `unsure`.
- A new alert is an entry in `NOTICES` and a query in `scan`; a new report is an entry in `REPORTS`. Filters, details, CSV and permission follow from it.
- All SQL uses parameters. HTML is escaped by the `html` tag. Inline scripts are blocked. Posts from other sites are refused.
- Saves that touch several rows run in one transaction.
- Changes made through `db.insert`, `db.update`, `db.remove` and `db.set` are logged with old and new values. A raw `db.run` is logged only as "this page was saved", so avoid it for data (see `setCaps` in `src/admin.js` for the exception).
- A new master list is a new entry in `MASTERS`; form, list, history and CSV follow from it.
