# Requirements and gaps

Source: "PRINT & PACK ERP PRO" master prompt from the owner. This page condenses it and says what exists today.
Status: **done** = built and tested, **part** = a smaller version works, **no** = not started. The phase is where the rest is planned.

| Area | Status | What works | What is missing | Phase |
|---|---|---|---|---|
| Login, roles, permissions | done | 14 roles, permissions editable per role, checked on the server on every page, approval rules with up to three steps | Approvals for purchases, stock corrections, overtime, payroll and postings | 5–7 |
| Company and branches | part | One company; staff can be tied to a branch and then see only its jobs and invoices | Several companies in one database; stock and accounts per branch | 5, 6 |
| Departments, operations | done | Lists with history, on/off, import and export | | |
| Customers | part | Types, contacts, delivery addresses, credit limit and days, salesman, usual profit, ledger, logo, login, follow-ups | Fixed price list per customer | 6 |
| Suppliers | part | Services, lead time, contacts, ledger | Quality history | 5 |
| Materials | part | GSM, size, form, grain, brand, coating, pack size, unit conversion from real dimensions | Warehouses, racks, lots | 5 |
| Machines | part | Sheet and print limits, GSM, colours, speed, setup, hourly cost, condition, hours a day, repairs and planned maintenance, use of the last 30 days | Named shifts, operator skills, repair cost in the accounts | 6, 7 |
| Rates | done | Setup, running and minimum charge per operation, machine or supplier, quantity tiers, start dates, material price list, approval of changes | | |
| Costing | part | Own product templates, parts, layouts, alternatives, quantity breaks, frozen versions, technical check | Confirmation with real cost sheets, folding signatures | with the press |
| Dies and tooling | part | Dies, blocks and plates with owner, condition, paper weight, use, reservation, suggestions | Exact fit to each die-cutting machine | later |
| CRM | done | Leads with stages, calls, visits with optional place and photo, follow-ups, a salesman's own customers | Reminders by message | 8 |
| Quotations and orders | part | Several jobs per order, numbered versions with validity, differences, approval, online answer and proof, locked prices, repeat orders, customer PO | Partial delivery (5), partial and joint invoices (6) | 5–6 |
| Design | part | Mockups; artwork versions with checklist, customer answer by link or by staff, approval locked to one version, design queue | Notes drawn on the picture, answers inside the customer login, virus scan of uploads | 8, 9 |
| Workflow and shop floor | done | Own workflows, job cards with QR, counting good and rejected, rework, holds, quality checklists, plan per machine | Camera scanning inside the app | 8 |
| Stock and buying | part | Purchase, use, count, stock ordered for a job, average cost | Reservations, offcuts, partial receipt, requisitions | 5 |
| Outsourcing, packing, delivery | no | Supplier rates only | All of it | 5 |
| Accounts | part | Invoices, credit notes, payments, ledgers, expenses, profit report | Double entry, periods, bank, balance sheet, partial invoices | 6 |
| E-invoicing | part | Peppol PINT AE files for invoices and full credit notes | Sending through an accredited provider | 6, 8 |
| Commission and targets | part | Percentage of the invoice, monthly target | Commission on money collected, tiers, minimum margin | 7 |
| HR and payroll | no | | All of it | 7 |
| Customer portal | part | Own jobs, stage and mockups | Approvals, quote requests, statement | 8 |
| Notifications, WhatsApp, email | no | | All of it | 8 |
| Change log, backup | done | Who, when, old and new value; full backup download | Automatic off-site backup | 9 |
| Interface | part | Grouped menu, search, "+ New", breadcrumbs, home per role, dark theme, phone, Arabic | Saved views, notifications, Urdu | 8 |

## Phases

1. Base, permissions, branches, master lists, interface
2. Product templates, estimation, layouts, quantity breaks, versions, tooling
3. CRM, approvals, quotations, several jobs per order
4. Design approval, own workflows, job cards with QR, scheduling, quality
5. Stock, purchasing, offcuts, outsourcing, packing, delivery
6. Accounting, invoices, actual cost and profit
7. HR, attendance, payroll, targets, commission
8. Portal, notifications, integrations, reports
9. Acceptance testing, security and restore tests, training, installation

## Rules that apply to every phase

- No invented prices, legal rates, commission or payroll rules. They are settings, and demo values are marked as demo.
- An issued invoice or an approved quotation never changes when a rate changes.
- Nothing is called finished until it is built and tested. No claim of legal compliance without checking.
