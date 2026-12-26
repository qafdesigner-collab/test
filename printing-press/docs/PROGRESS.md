# Progress

Read this first in a new session, and update it at the end of each phase.

- [x] **Phase 1: base**
- [x] **Phase 2: templates, estimation, tooling** (built and tested; formulas still to be confirmed with real cost sheets)
- [x] Phase 3: CRM, approvals, quotations, several jobs per order
- [x] Phase 4: artwork approval, workflows, job cards, scheduling, quality (step times are examples until the press enters its own)
- [x] Phase 5: stock, purchasing, leftovers, outside work, packing and delivery
- [x] Phase 6: accounting, part and joint invoices, actual cost and profit (the press's accountant still has to check the accounts and VAT)
- [x] Phase 7: sales targets, commission, HR and payroll (the rules are typed by the press; an accountant or HR adviser still has to check them)
- [x] Phase 8: customer login, alerts, messages, connections, dashboard and reports (sending was tested against a test mail server and an imitation of WhatsApp, not with real accounts)
- [ ] Phase 9: acceptance, security and restore tests, training, installation ← next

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

## Phase 5

Built: places in the store; reserved, free and issued stock per job; return of unused material; count of a whole place; damaged goods; material a customer
brings; leftovers with real size that are suggested and never taken by the system; requests to buy, supplier prices side by side, purchase orders with approval,
part deliveries, refused goods, supplier invoice compared with the goods, goods sent back, supplier report; outside work for one step or a whole job, in parts, with
good, bad and lost pieces, slip and invoice; packing with box labels; deliveries in parts and for several jobs, driver role and page, delivery note, photo,
failed trips, returns and complaints, the customer confirms receipt in the customer login; material and outside cost on each job.

Left out on purpose: following single lots (stock cost is an average per material); a signature drawn on the screen (a photo of the signed note instead);
the cost of a trip is only a note and not in the accounts (6); part invoices (6); messages to suppliers and customers sent by the system (8).
Goods ordered without a price cost jobs nothing until the supplier invoice is entered; the order says so. A role whose permissions were changed by hand
does not get the three new permissions by itself.

Verified: `npm test` passes all 94 tests, including many people reserving the same material at once and outside work coming back in parts. A Phase 4 database
upgraded with its old data unchanged, its jobs open, and an old stock order was received. In a browser: 288 page views of 10 roles in English and Arabic, computer and
phone width, no errors and nothing wider than the screen; from a request to buy to the supplier invoice, outside work, delivery on a phone and a complaint using only buttons.
Not verified: a label printer, a real phone camera, and the minimum stock and prices of a real press.

## Phase 6

Built: double-entry books that every invoice, credit note, payment, expense, stock movement and supplier invoice writes to by itself; chart of accounts;
entries by hand with approval; cash, petty cash and several banks; comparing with the bank statement; closing and reopening months; trial balance, profit and
loss, balance sheet, cash flow, who owes what and for how long; VAT page and VAT rates with a start date; machines losing value month by month. Invoices
for a percentage, an amount, some pieces, several jobs together, or an extra charge; proforma; credit notes for a part; receipts and vouchers; account
statements. Planned against real cost per job, provisional until somebody makes it final, and a report by job, customer, salesman, branch and product.

Left out on purpose: other currencies; separate books per branch or company; importing bank files; writing the VAT return; sending e-invoices; the cost of a
delivery trip or a repair (enter it under Expenses, with the job number if it belongs to one). An advance is not itself a tax invoice: whether one is needed is
the accountant's decision, and "Percentage" makes it. Changing permissions by hand before this phase means the role does not get "Accounts" by itself.

Verified: `npm test` passes all 109 tests. One of them does 120 mixed invoices, payments, credit notes and cancellations and checks that the books still equal the lists.
A Phase 5 database upgraded with its old data unchanged, its jobs open, and books that balance. In a browser: 240 page views of 7 roles in English and Arabic,
computer and phone width, no errors and nothing wider than the screen; from part invoice to payment, credit note, approval and closed month using only buttons. Nine e-invoice files
(part, joint, extra charge, part credit notes) passed the PINT AE 2026.11 rules and the UBL schema.
Not verified: the chart of accounts, VAT and reports by an accountant, and a real bank statement.

## Phase 7

Built: staff files with documents, scans and warnings before they run out; shifts, also over midnight; coming and leaving on the phone; late, early, missing and
absent; import from an attendance machine as CSV; corrections, leave and overtime as requests that somebody else answers; leave with balance and steps of
pay; "My work" with own times, requests and payslips. Targets per month, quarter and year. Commission rules with a start date: on what was invoiced, paid or
earned as final profit, steps, lowest profit, highest amount, bonus for the target, a second salesman, exceptions per job; fixed per month. Salaries with a
start date, bonuses, deductions, advances, payroll with approval, lock, payment in parts, payslips, CSV list, last payroll and end of service. Payroll writes
to the books as totals only.

Left out on purpose: a bank file for the Wage Protection System (no official file layout could be checked, so the CSV is only a list); direct connection to
attendance machines; months 6 to 12 of annual leave have their own rule in UAE law and need a correction by hand; setting money aside for end of service
in the books; operator skills in the plan; repair costs in the accounts (enter them under Expenses). Someone with one shift has the same hours every working day.

Verified: `npm test` passes all 121 tests. A Phase 6 database upgraded with its old data unchanged and the same commission as before. In a browser: 188 page
views of 7 roles in English and Arabic, computer and phone width, no errors and nothing wider than the screen; from checking in to an approved, paid payroll and
its payslip using only buttons.
Not verified: the example rules by an adviser (the text of the law was read only through search results), a real attendance machine, a real bank list, a real phone.

## Decisions

| Decision | Why |
|---|---|
| Keep Node.js and SQLite instead of Laravel and MySQL | The prompt says to preserve a working system. See ARCHITECTURE.md for when to change |
| One company per database, branches inside it | Simplest safe start |
| Branch limits cover jobs and invoices only | Stock and books are shared; profit per branch is in Profit by job |
| Payments are matched to invoices each time they are read, not stored | A cancelled invoice or payment can never leave a wrong match behind |
| Machine time, wages and overhead of a job stay out of the books | Salaries and rent are entered there already, so nothing counts twice |
| Salaries stand in the books as one total per payroll | People who see the books must not see what somebody earns |
| The change log says that staff data changed, never what it was | The same people may read the log |
| Commission is worked out as "all until today minus what was counted before" | Part payments, refunds and cancellations can then never be paid twice |
| A day without a record is paid, with a warning | The system must not take money off for a day nobody looked at |
| Leave counts from the day a person is entered | Nobody knows here what was taken before; the rest is a correction |
| A job card is optional unless Workflows says otherwise | Running jobs and small jobs keep working as before |
| Goods are owed for from the day they arrive, at the price of the order | The supplier invoice then only changes the difference, and a missing invoice is visible |
| Leftovers have no value | The first job paid for the whole sheet, so nothing is counted twice |
| Migrations only add; the database is copied first | Safe to go back |

## Assumptions to confirm with the owner

- Quotations are valid for 30 days unless Settings says otherwise
- The manager is the approver in every rule; only the credit rule is on
- The order desk may record the customer's yes; the online link alone does not start a job
- Used credit = unpaid balance + approved work not yet invoiced, including VAT
- Commission: which rule to use. An upgraded database goes on with the old percentage of the invoice; a new one has no rule and pays nothing until one is entered
- Payroll rules: overtime, unpaid days, end of service, kinds of leave. Examples from UAE law can be filled in, and nothing is saved without being checked
- Only the staff office and the admin see staff files and salaries. The manager sees attendance, and more only when the admin allows it
- Only the admin approves a payroll
- Reserving materials when a job starts is off until it is switched on in Settings
- Approvals for purchase orders and stock corrections are off; the amounts are to be chosen by the owner
- Outside work is paid for good pieces only when the price is per piece; another amount needs a note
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

## Phase 8

Built: customer login with quotations, artwork answers, requests with files, order again, complaints, deliveries, messages, invoices and statement; alerts
for staff with a bell, choices per person and a joint email; "Send to the customer" by WhatsApp link, email or copy; automatic messages that are off until
switched on; an outbox with safe retries; dashboard per permission; 14 reports with filters, details, CSV and saved views; read-only connection for other programs.

Verified: all 130 tests. In a browser: 93 pages of 12 roles in English and Arabic at computer and phone width without errors, and the main buttons of the
customer, salesman and admin. A version 9 database with demo data was upgraded and no old value changed. With 5,400 jobs, 900 invoices and 16,000 steps every
measured page answered within 0.2 seconds and the check for alerts took 0.1 seconds.

Not verified: a real mail account, the real WhatsApp service, and reports against the press's own figures.

Left out on purpose:

- Emails carry text and a link. A PDF is not attached; the customer opens the page and saves it
- Sending e-invoices needs the provider the owner chooses. A WPS file and links to attendance machines need their exact format
- Notes drawn on artwork, camera scanning inside the app, operator skills, commission per product group, webhooks, Urdu
- Virus scan of uploads: Phase 9

| Decision | Why |
|---|---|
| Existing customer logins see no prices after the upgrade | Until now they were promised none; the press switches it on per login |
| A customer sees only the newest artwork that was sent to them | Drafts, working files and die lines stay inside |
| An answer in the login is stored exactly like the online link, and still does not start a job | One rule for every way of answering |
| A message is not sent again by itself when the line broke after the text went out | It may have arrived; a person decides |
| Automatic messages only for customers who agreed, and only for things that happen after switching on | Nobody gets a flood of old invoices |
| Passwords and keys of mail and WhatsApp are set on the server only | They can then never appear on a page, in the change log or in a backup of the database |
| An alert closes by itself when the reason is gone | The list stays short |
| Report totals come from the same records as the books; tests compare them | Two pages must never show two different sales figures |

## Next: Phase 9

Acceptance test of the whole way from lead to paid invoice, security review, automatic backup and a tested restore, virus scan of uploads, guide and training
per role, installation. Nothing is installed anywhere without the owner's yes. Needed from the owner: where to install it and a domain, the open points above,
which messages should go out, and a mail account.
