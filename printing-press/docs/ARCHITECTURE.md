# Architecture

One Node.js program (22.13 or later) with Express 5 and one SQLite database file. Pages are made on the server; a small
script in the browser adds the live price, uploads, tabs and menu. Two runtime packages: `express` and `busboy`.

## Why not Laravel and MySQL

The master prompt recommends them, but also says to keep a working system. This one already works, so it stays.

- Gained: nothing is rebuilt, one file to back up, cheap to host.
- Given up: one server only, one writer at a time, no ready-made Laravel packages. PHP-only shared hosting (cPanel) will not run it unless the host offers Node.js.
- Change this when: several servers or companies must share one database, or many people saving at the same time slows it down. Measure first. Then move to PostgreSQL or MySQL, before Phase 6 at the latest.

## Files

| File | Job |
|---|---|
| `server.js`, `src/app.js` | Start, security headers, change log, connects all pages |
| `src/db.js`, `src/migrations.js` | Database, upgrades, recording of changes |
| `src/util.js` | Roles, permissions (`need`, `can`), job limits (`jobScope`), input checks |
| `src/auth.js` | Login and sessions |
| `src/home.js` | Home per role, search, `nextStep` (what each person does next on a job) |
| `src/masters.js` | Machines, operations, departments, branches, rates, units, CSV, change log page |
| `src/orders.js`, `src/plan.js`, `src/designs.js`, `src/files.js` | Orders, invoices, planning, mockups, dies, uploads |
| `src/parties.js`, `src/stock.js`, `src/sales.js`, `src/admin.js`, `src/einvoice.js`, `src/portal.js` | Customers and suppliers, stock, commission, settings, e-invoice, customer pages |
| `src/formula.js`, `src/estimate.js` | Safe formulas and the estimator. No database, so easy to test |
| `src/templates.js`, `src/quotes.js` | Product templates; pricing pages, cost sheets, technical check |
| `public/calc.js` | Quick price formulas, the same file in the browser and on the server |

## Rules in the code

- Every page checks permission on the server. Lists of jobs go through `jobScope`, single jobs through `visible`.
- Money is a whole number of thousandths. Rates per unit are millionths.
- All SQL uses parameters. HTML is escaped by the `html` tag. Inline scripts are blocked. Posts from other sites are refused.
- Saves that touch several rows run in one transaction.
- Changes made through `db.insert`, `db.update`, `db.remove` and `db.set` are logged with old and new values. A raw `db.run` is logged only as "this page was saved", so avoid it for data (see `setCaps` in `src/admin.js` for the exception).
- A new master list is a new entry in `MASTERS`; form, list, history and CSV follow from it.
