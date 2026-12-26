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
a percentage of the price, over the credit limit, cancelling a job in production, new rates and prices, purchase orders and stock corrections above an amount. An order without a price counts as above it. Only the credit rule is on at the start.
Nobody except the admin can approve their own request. The last role in the list, and the admin, can do these things without asking. A refusal needs a reason. Requests and answers are never deleted.

## A job

Quotation → Design → Printing → Finishing → Ready → Delivered → Invoice → Payment

The job page shows these stages as a timeline, and one button shows the next step to the person who can do it. A job with a released job card moves
through them by itself as its steps are finished; a job without one is moved by hand, unless Workflows says every job needs a card.
The invoice can be issued at any time after the customer agreed. A job that takes the customer over the credit limit waits for approval,
unless the person starting it may approve that. Used credit = unpaid balance + approved work not yet invoiced.

A job priced with a template cannot start until someone with "Product templates and technical approval" has checked it, if: the template is not checked,
a flat size or a cost was typed by hand, the die is only close in size, worn, reserved, someone else's or without a saved construction, the margin is
below the minimum in Settings, or the price is below the cost. Starting the job reserves the die; ready, delivered or cancelled frees it.

## Artwork

1. Someone uploads the file that will be printed. Each upload is a numbered version; old ones are kept.
2. A person with "Check artwork before printing" ticks the checklist.
3. The customer answers by an online link, or staff record the answer with who and how. The link opens only that file. Never upload a file with the die line on it.
4. Only a version that is both checked and agreed is approved. A new version cancels the approval and stops the printing until it is approved too.

## Job card

A **workflow** is a list of steps with the order they follow. The ones supplied are examples to correct. "Make the job card" copies one into the job, with
machines, quantities and times taken from the cost sheet where there is one. It is a draft until **Release to production**, which is refused while something is missing.

- A step can start only when the steps before it are finished, or have passed on enough good pieces. Nobody can skip a step or a quality check from the shop floor.
- Workers type good and rejected pieces. Rejected pieces need a reason. Counting more than arrived needs a supervisor and a note.
- A quality check passes pieces, rejects them, or sends them back as rework. Passing with a failed point needs "Job cards, workflows and holds" and a note.
- After release, a change to the card needs a reason and is kept in its history. Finished steps can be reopened by the same permission, unless a later step already used the pieces.
- **Hold** stops all work on a job. A new artwork version, changed items or a cancelled quotation also stop it.
- The QR code on the job ticket opens the job after login. A USB scanner can type into the box on the shop floor page.

The **plan** puts steps on machines by urgency, then due date, one job at a time per machine, within the machine's hours, working days, holidays and repairs.
It never invents a time: a job with a missing time is listed with what is missing. Jobs without a card are planned separately by stage.

## Stock and buying

Stock shows what is there, what is **reserved** for jobs and what is **free**. A job takes its own reservation first, then free stock, never what another job reserved.
When a count finds less than was reserved, the newest reservations are reduced. A delivered or cancelled job lets its reservations go.

Request → order (draft) → approval if a rule asks for it → ordered → received in parts → supplier invoice. Refused goods are counted but do not enter the stock.
The invoice is compared with what came; a difference needs a note and changes the supplier's account and the stock value by that difference. Material owned by a customer has
no value and can only be used for that customer. Leftovers are offered on a job when they are big enough; a person decides.

## Work done outside

One step of a job card, or the whole job, goes to a supplier with a slip that does not name the customer. More cannot come back than was sent, and bad or lost pieces need a reason.
The step counts the same pieces and closes when nothing is left. The invoice goes to the supplier's account and to the cost of the job.

## Delivery

Planned → on the way → delivered, with the name of who took the goods, and a photo if wanted. A delivery can hold part of a job, or several jobs of one customer.
A job with a job card can only send pieces that its last steps finished. The job becomes Delivered when all its pieces have arrived; "Yes, delivered" does it without a delivery note.
Returned goods and complaints are decided by the order desk or quality: send good pieces, print again, give money back, or nothing. The page itself moves no money.

## Invoices, payments and books

1. **Invoices** shows what is ready to invoice. Bill everything, a percentage, an amount or some pieces, add other jobs of the order, or an extra charge. The system never bills more than was agreed.
2. A payment for an invoice covers it first. A payment for a job covers that job's invoices; the rest waits for it as an advance until it is completely invoiced. Everything else covers the oldest debt.
3. A wrong invoice is cancelled as a whole. For a part, issue a credit note; whoever may not cancel invoices always needs a yes for it.
4. Every record writes its own entries under **Accounts**. Entries by hand are only for what no page records. Nothing is deleted: a mistake gets an opposite entry.
5. Close a month when it is checked. Closing is refused while a check on the Accounts page fails; only someone who may cancel can open it again, with a reason.
6. The result of a job is provisional until it is delivered, invoiced and made final. Later changes are shown next to the final result.

## Staff, commission and payroll

1. The staff office adds a person, their documents and salary, and links a login if there is one.
2. People check in and out on "My work" or an attendance list is imported. Forgotten times, leave and overtime are requests; nobody answers their own (except the admin).
3. After the month: fix the commission of each salesman, then "Make the payroll". It shows how every amount is made up and what is unusual.
4. The admin approves. From then on nothing used in it can change; a later difference is a bonus or deduction. Refusing or cancelling frees everything again.
5. Record the payment, for everybody or some. Everyone finds their payslip on "My work".
6. When somebody leaves, "This person leaves" works out the end of service and puts it into the last payroll.

## Customers, alerts and messages

1. On a customer's page add a login. Tick "May see quotations, invoices and the statement" only for people who may see amounts.
2. The customer answers quotations and artwork, asks for a price, orders again, reports a problem and writes messages. Each of these shows as an alert to the people who handle that customer.
3. A request becomes a lead. "The same as before" on it copies the old job into a new order with a new quotation.
4. "Send to the customer" on a quotation, artwork or invoice prepares the text; payment reminders are on the customer's Messages tab. It goes by WhatsApp from your own phone, by email, or is copied. The Sent messages page keeps the history.
5. Automatic messages: the admin switches each one on. They go only to customers whose agreement is ticked under Details.
6. "May have been sent" means the line broke in the middle. Ask the customer before sending again.
7. Alerts: everyone chooses under Alerts what to see and what to get by email. An alert goes away when the reason is gone.

## Who sees what

- **Own jobs only**: designers and salesmen see jobs assigned to them. Others with "See every job" see all.
- **Branch**: a person tied to a branch sees only its jobs, plan and invoices, and new orders go to that branch. A person without one sees all branches. Customers, ledgers, stock, dies, expenses and reports are shared by all branches.
- **Leads**: salesmen see leads given to them or added by them, and under "My customers" the customers given to them. Others with "Leads, visits and follow-ups" who see every job see all leads of their branch.
- **Quotations**: salesmen see those of their own jobs, without costs or profit.
- **Staff**: files and scans need "Staff files and documents", salaries and payslips "Salaries, commission and payroll". Everyone sees their own papers, times and final payslips. The change log and the books never show what one person earns.
- **Prices**: hidden from anyone without "See costs and prices". The change log shows prices, so give that permission with care.
- **Drivers**: only deliveries that are theirs or have no driver yet. No jobs, customers or prices.
- **Storekeepers** receive and count goods without seeing prices.
- **Customers**: their own jobs, mockups and deliveries. The newest artwork sent to them and files they sent. Quotations, invoices and the statement only when their login allows it. Never dies, die lines, working files, costs or profit.
- **Dashboard and reports**: each part shows only to people who may open the page behind it, with the same limits for branch and own jobs. Downloading needs "Download reports and lists as files".
- **Other programs**: only with a key made by the admin, only for the lists ticked, never costs, files or staff data.
- Only the admin has settings, users, permissions and backup. This cannot be given to another role.

## Standard permissions

The admin can change these on the Permissions page. A role whose list was changed there does not get new permissions by itself after an upgrade.

| Role | Can |
|---|---|
| Admin | Everything |
| Manager | Everything except settings, users, permissions, backup, staff files and salaries |
| Staff office (HR) | Staff files and documents; Attendance, leave and overtime; Salaries, commission and payroll; Download reports and lists as files |
| Sales manager | See every job, not only their own; See costs and prices; Create and change orders; Leads, visits and follow-ups; Customer profiles; Products and mockups; See every salesman's figures; See dies; Download reports and lists as files |
| Order desk | See every job, not only their own; See costs and prices; Create and change orders; Leads, visits and follow-ups; See stock; Issue stock to jobs; Move a job to the next step; Customer profiles; Products and mockups; See dies; Production plan; Job cards, workflows and holds; Work done outside; Packing and deliveries |
| Estimator | See every job, not only their own; See costs and prices; Create and change orders; Leads, visits and follow-ups; Customer profiles; Products and mockups; See dies; See stock; Rates; Production plan; Product templates and technical approval |
| Accountant | See every job, not only their own; See costs and prices; Invoices, payments and expenses; Accounts, manual entries and closing a month; Order, buy and correct stock; See stock; Issue stock to jobs; Customer profiles; Set credit limits and approve over the limit; Suppliers; Reports; Download reports and lists as files |
| Designer | Move a job to the next step; Customer profiles; Products and mockups; Check artwork before printing; See dies; Add and change dies |
| Production supervisor | See every job, not only their own; See stock; Issue stock to jobs; Move a job to the next step; See dies; Production plan; Products and mockups; Machines, materials and departments; Job cards, workflows and holds; Quality checks; Check artwork before printing; Receive, count and move stock; Work done outside; Packing and deliveries; Attendance, leave and overtime |
| Production | See every job, not only their own; See stock; Issue stock to jobs; Move a job to the next step; See dies; Production plan |
| Die maker and die-cutting | See every job, not only their own; Move a job to the next step; See dies; Add and change dies; Production plan |
| Storekeeper | See every job, not only their own; See stock; Issue stock to jobs; See dies; Receive, count and move stock; Packing and deliveries |
| Purchaser | See every job, not only their own; See stock; Order, buy and correct stock; Suppliers; Machines, materials and departments; Receive, count and move stock; Work done outside |
| Salesman | Own jobs, quotations and customers, own sales and commission; Leads, visits and follow-ups |
| Driver | Packing and deliveries |
