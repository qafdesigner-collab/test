# Workflow and permissions

## A job

Quotation → Design → Printing → Finishing → Ready → Delivered → Invoice → Payment

The stages are fixed until Phase 4. The job page shows them as a timeline, and one button shows the next step to the person who can do it.
The invoice can be issued at any time after approval. Approving a quotation is refused when it takes the customer over the
credit limit, unless the person may approve that. Used credit = unpaid balance + approved work not yet invoiced.

A job priced with a template cannot start until someone with "Product templates and technical approval" has checked it, if: the template is not checked,
a flat size or a cost was typed by hand, the die is only close in size, worn, reserved, someone else's or without a saved construction, the margin is
below the minimum in Settings, or the price is below the cost. Starting the job reserves the die; ready, delivered or cancelled frees it.

## Who sees what

- **Own jobs only**: designers and salesmen see jobs assigned to them. Others with "See every job" see all.
- **Branch**: a person tied to a branch sees only its jobs, plan and invoices, and new orders go to that branch. A person without one sees all branches. Customers, ledgers, stock, dies, expenses and reports are shared by all branches.
- **Prices**: hidden from anyone without "See costs and prices". The change log shows prices, so give that permission with care.
- **Customers**: their own jobs and mockups. Never dies, die lines or prices.
- Only the admin has settings, users, permissions and backup. This cannot be given to another role.

## Standard permissions

The admin can change these on the Permissions page.

| Role | Can |
|---|---|
| Admin | Everything |
| Manager | Everything except settings, users, permissions and backup |
| Sales manager | See every job, not only their own; See costs and prices; Create and change orders; Customer profiles; Products and mockups; See every salesman's figures; See dies |
| Order desk | See every job, not only their own; See costs and prices; Create and change orders; See stock; Issue stock to jobs; Move a job to the next step; Customer profiles; Products and mockups; See dies; Production plan |
| Estimator | See every job, not only their own; See costs and prices; Create and change orders; Customer profiles; Products and mockups; See dies; See stock; Rates; Production plan; Product templates and technical approval |
| Accountant | See every job, not only their own; See costs and prices; Invoices, payments and expenses; Order, buy and correct stock; See stock; Issue stock to jobs; Customer profiles; Set credit limits and approve over the limit; Suppliers; Reports |
| Designer | Move a job to the next step; Customer profiles; Products and mockups; See dies; Add and change dies |
| Production supervisor | See every job, not only their own; See stock; Issue stock to jobs; Move a job to the next step; See dies; Production plan; Products and mockups; Machines, materials and departments |
| Production | See every job, not only their own; See stock; Issue stock to jobs; Move a job to the next step; See dies; Production plan |
| Die maker and die-cutting | See every job, not only their own; Move a job to the next step; See dies; Add and change dies; Production plan |
| Storekeeper | See every job, not only their own; See stock; Issue stock to jobs; See dies |
| Purchaser | See every job, not only their own; See stock; Order, buy and correct stock; Suppliers; Machines, materials and departments |
| Salesman | Own jobs, own sales and commission |
