# Requirements and gaps

Source: "PRINT & PACK ERP PRO" master prompt from the owner. This page condenses it and says what exists today.
Status: **done** = built and tested, **part** = a smaller version works, **no** = not started. The phase is where the rest is planned.

| Area | Status | What works | What is missing | Phase |
|---|---|---|---|---|
| Login, roles, permissions | done | 16 roles, permissions editable per role, checked on the server on every page, approval rules with up to three steps | | |
| Company and branches | part | One company; staff can be tied to a branch and then see only its jobs and invoices | Several companies in one database; stock and books per branch | later |
| Departments, operations | done | Lists with history, on/off, import and export | | |
| Customers | part | Types, contacts, delivery addresses, credit limit and days, salesman, usual profit, ledger, logo, login, follow-ups | Fixed price list per customer | later |
| Suppliers | done | Services, lead time, contacts, ledger, prices offered and paid, days, late and bad shares from real records | | |
| Materials | part | GSM, size, form, grain, brand, coating, pack size, unit conversion from real dimensions | Following single lots (cost is an average per material) | later |
| Machines | part | Sheet and print limits, GSM, colours, speed, setup, hourly cost, condition, hours a day, repairs and planned maintenance, use of the last 30 days | Named shifts, operator skills, repair cost linked to the accounts | later |
| Rates | done | Setup, running and minimum charge per operation, machine or supplier, quantity tiers, start dates, material price list, approval of changes | | |
| Costing | part | Own product templates, parts, layouts, alternatives, quantity breaks, frozen versions, technical check | Confirmation with real cost sheets, folding signatures | with the press |
| Dies and tooling | part | Dies, blocks and plates with owner, condition, paper weight, use, reservation, suggestions | Exact fit to each die-cutting machine | later |
| CRM | done | Leads with stages, calls, visits with optional place and photo, follow-ups, a salesman's own customers, reminders as alerts and by email |  |  |
| Quotations and orders | done | Several jobs per order, numbered versions with validity, differences, approval, online answer and proof, locked prices, repeat orders, customer PO, partial delivery, part and joint invoices | | |
| Design | part | Mockups; artwork versions with checklist, customer answer in the login, by link or by staff, approval locked to one version, design queue | Notes drawn on the picture, virus scan of uploads | 9, later |
| Workflow and shop floor | done | Own workflows, job cards with QR, counting good and rejected, rework, holds, quality checklists, plan per machine | Camera scanning inside the app (the phone camera opens the QR code) | later |
| Stock and buying | done | Places, reserved and free stock, issue and return, counts with approval, damaged goods, material owned by a customer, leftovers, requests, supplier prices, purchase orders with approval, part deliveries, refused goods, invoice check, goods sent back | Lots, a stock value per place | later |
| Outsourcing, packing, delivery | done | Outside work for a step or a whole job with good, bad and lost counts, price comparison, slip, invoice; boxes and labels, deliveries in parts, driver page, delivery note, photo, returns and complaints, customer confirms online | Route planning, drawing a signature on the screen (a photo of the signed note instead) | later |
| Accounts | part | Double entry, chart, months closed and reopened, bank comparison, part and joint invoices, proforma, credit notes, receipts, expenses, VAT page, ageing, profit and loss, balance sheet, cash flow, machines losing value | Check by an accountant; other currencies; bank files | with the press, later |
| Actual cost and profit | done | Planned and real material, machine time, wages, outside work, overhead and direct costs per job; provisional and final; report by job, customer, salesman, branch, product | | |
| E-invoicing | part | Peppol PINT AE files for invoices and credit notes, whole or part | Sending through an accredited provider, chosen by the owner | with the press |
| Commission and targets | done | Dated rules on invoiced, collected or final profit, steps, lowest profit, cap, bonus, split, exceptions; month, quarter and year targets | Different rates per product or customer group | later |
| HR and payroll | done | Staff files, documents and warnings, attendance, leave, overtime, payroll, payslips, end of service | Verified WPS file, direct link to attendance machines, operator skills | later |
| Customer portal | done | Own jobs with timeline, quotations and artwork answers, requests with files, order again, complaints, deliveries, messages; invoices and statement per login |  |  |
| Notifications, WhatsApp, email | part | Alerts per role with choices and email; messages in English and Arabic, consent, retries, history; WhatsApp by link or through Meta's official service | Test with real accounts; PDF attached to emails | with the press, later |
| Dashboard and reports | done | Dashboard per permission; 14 reports with filters, details and CSV, next to the accounting reports | Check against the press's own figures | with the press |
| Connection for other programs | part | Read-only lists of jobs, customers, invoices and stock with a key | Writing, webhooks | later |
| Change log, backup | done | Who, when, old and new value; full backup download | Automatic off-site backup | 9 |
| Interface | part | Grouped menu, search, "+ New", breadcrumbs, home per role, dark theme, phone, Arabic, alerts, dashboard, saved reports | Urdu | later |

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
