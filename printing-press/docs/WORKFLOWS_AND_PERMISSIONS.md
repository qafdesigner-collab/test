# Workflow and permissions

## From lead to order

New → Contacted → Waiting for a price → Quoted → Won, or Lost with a reason. Calls, visits and follow-ups are kept on the lead and on the
customer. "Make a quotation" turns a lead into one customer and one order, once only. It is won when the customer agrees.

## An order and its quotation

An order can hold several jobs. Each job has its own items, price, dates, designer, stage and invoice. Customer, branch and salesman are the same for all of them.

1. **Prepare quotation** copies the prices of every open job into a numbered version (`Q-0009-1`). It is never edited; a change makes `Q-0009-2` and shows the differences.
2. If a rule asks for it, the version waits for approval before it can be sent or accepted.
3. The customer agrees to all or some of the jobs. Who agreed, how, when and an optional file are kept. The online link records the answer but does not start the job.
4. The agreed jobs start, unless a technical check or the credit limit holds them back.

"Customer agreed, start the job" on a job does steps 1 to 4 at once. An expired, changed, refused or replaced version cannot be accepted.
An agreed job is locked. "Change the agreed job" needs a reason, and the job cannot be invoiced until the customer agrees to a new version.
"Order again" copies the work into a new order with today's rates and lists what to check, such as prices that were typed by hand.

## Approvals

The admin sets on **Approval rules** what needs a yes, and up to three roles that answer one after the other: discount above a percentage, profit below
a percentage of the price, over the credit limit, cancelling a job in production, new rates and prices. Only the credit rule is on at the start.
Nobody except the admin can approve their own request. The last role in the list, and the admin, can do these things without asking. A refusal needs a reason. Requests and answers are never deleted.

## A job

Quotation → Design → Printing → Finishing → Ready → Delivered → Invoice → Payment

The stages are fixed until Phase 4. The job page shows them as a timeline, and one button shows the next step to the person who can do it.
The invoice can be issued at any time after the customer agreed. A job that takes the customer over the credit limit waits for approval,
unless the person starting it may approve that. Used credit = unpaid balance + approved work not yet invoiced.

A job priced with a template cannot start until someone with "Product templates and technical approval" has checked it, if: the template is not checked,
a flat size or a cost was typed by hand, the die is only close in size, worn, reserved, someone else's or without a saved construction, the margin is
below the minimum in Settings, or the price is below the cost. Starting the job reserves the die; ready, delivered or cancelled frees it.

## Who sees what

- **Own jobs only**: designers and salesmen see jobs assigned to them. Others with "See every job" see all.
- **Branch**: a person tied to a branch sees only its jobs, plan and invoices, and new orders go to that branch. A person without one sees all branches. Customers, ledgers, stock, dies, expenses and reports are shared by all branches.
- **Leads**: salesmen see leads given to them or added by them, and under "My customers" the customers given to them. Others with "Leads, visits and follow-ups" who see every job see all leads of their branch.
- **Quotations**: salesmen see those of their own jobs, without costs or profit.
- **Prices**: hidden from anyone without "See costs and prices". The change log shows prices, so give that permission with care.
- **Customers**: their own jobs and mockups. Never dies, die lines or prices.
- Only the admin has settings, users, permissions and backup. This cannot be given to another role.

## Standard permissions

The admin can change these on the Permissions page.

| Role | Can |
|---|---|
| Admin | Everything |
| Manager | Everything except settings, users, permissions and backup |
| Sales manager | See every job, not only their own; See costs and prices; Create and change orders; Leads, visits and follow-ups; Customer profiles; Products and mockups; See every salesman's figures; See dies |
| Order desk | See every job, not only their own; See costs and prices; Create and change orders; Leads, visits and follow-ups; See stock; Issue stock to jobs; Move a job to the next step; Customer profiles; Products and mockups; See dies; Production plan |
| Estimator | See every job, not only their own; See costs and prices; Create and change orders; Leads, visits and follow-ups; Customer profiles; Products and mockups; See dies; See stock; Rates; Production plan; Product templates and technical approval |
| Accountant | See every job, not only their own; See costs and prices; Invoices, payments and expenses; Order, buy and correct stock; See stock; Issue stock to jobs; Customer profiles; Set credit limits and approve over the limit; Suppliers; Reports |
| Designer | Move a job to the next step; Customer profiles; Products and mockups; See dies; Add and change dies |
| Production supervisor | See every job, not only their own; See stock; Issue stock to jobs; Move a job to the next step; See dies; Production plan; Products and mockups; Machines, materials and departments |
| Production | See every job, not only their own; See stock; Issue stock to jobs; Move a job to the next step; See dies; Production plan |
| Die maker and die-cutting | See every job, not only their own; Move a job to the next step; See dies; Add and change dies; Production plan |
| Storekeeper | See every job, not only their own; See stock; Issue stock to jobs; See dies |
| Purchaser | See every job, not only their own; See stock; Order, buy and correct stock; Suppliers; Machines, materials and departments |
| Salesman | Own jobs, quotations and customers, own sales and commission; Leads, visits and follow-ups |
