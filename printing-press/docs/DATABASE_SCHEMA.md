# Database, version 10

SQLite. `src/db.js` holds version 2, `src/migrations.js` every upgrade after it. A released upgrade is never edited.

## Rules

- Money: whole thousandths of the currency (`op_rates.run`: millionths). Dates: `YYYY-MM-DD` in the press's time zone. Sizes in cm, weight in GSM.
- Foreign keys are on. Upgrades run in one transaction, after a copy of the database is saved.
- Never deleted: orders, invoices, customers, suppliers, materials, machines, staff. They are cancelled or switched off.
- Never changed: issued invoices (they keep their own copy of all details), `op_rates` (a new price is a new row), `audit`.
- Numbers: order and die numbers are the row id; invoice numbers have their own counter and are given inside the transaction.
- One database per company.

## Relations

```mermaid
erDiagram
  parties ||--o{ contacts : party_id
  dies ||--o{ designs : die_id
  parties ||--o{ designs : party_id
  dies ||--o{ files : die_id
  designs ||--o{ files : design_id
  parties ||--o{ files : party_id
  users ||--o{ invoices : salesman_id
  parties ||--o{ invoices : customer_id
  orders ||--o{ invoices : order_id
  materials ||--o{ items : material_id
  orders ||--o{ items : order_id
  branches ||--o{ machines : branch_id
  departments ||--o{ machines : department_id
  parties ||--o{ materials : supplier_id
  moves ||--o{ moves : reversal_of
  orders ||--o{ moves : order_id
  parties ||--o{ moves : supplier_id
  materials ||--o{ moves : material_id
  parties ||--o{ op_rates : supplier_id
  operations ||--o{ op_rates : operation_id
  departments ||--o{ operations : department_id
  designs ||--o{ order_designs : design_id
  orders ||--o{ order_designs : order_id
  branches ||--o{ orders : branch_id
  users ||--o{ orders : salesman_id
  users ||--o{ orders : designer_id
  parties ||--o{ orders : customer_id
  users ||--o{ parties : salesman_id
  orders ||--o{ payments : order_id
  parties ||--o{ payments : party_id
  orders ||--o{ status_log : order_id
  moves ||--o{ stock_orders : move_id
  orders ||--o{ stock_orders : order_id
  parties ||--o{ stock_orders : supplier_id
  materials ||--o{ stock_orders : material_id
  departments ||--o{ users : department_id
  branches ||--o{ users : branch_id
  parties ||--o{ users : party_id
```

Links to `users` through `user_id` (who did it) are left out.

## Tables

| Table | Columns (→ table it points to) |
|---|---|
| `accounts` | id, code, name, type, key, money, active |
| `activities` | id, lead_id → leads, party_id → parties, kind, note, due, done_at, result, place, user_id → users, created_by → users, at |
| `addresses` | id, party_id → parties, label, address, city, person, phone, active |
| `advance_backs` | id, advance_id → advances, run_id → payruns, amount |
| `advances` | id, employee_id → employees, date, amount, per_month, money_id → accounts, note, void_date, key, user_id → users, at |
| `api_keys` | id, name, token_hash, areas, branch_id → branches, active, used_at, user_id → users, at |
| `approval_steps` | id, approval_id → approvals, no, role, user_id → users, at, ok, note |
| `approvals` | id, kind, order_id → orders, quotation_id → quotations, info, data, reason, status, user_id → users, at |
| `artwork_notes` | id, artwork_id → artworks, user_id → users, text, at |
| `artworks` | id, order_id → orders, no, file_id → files, user_id → users, at, checks, checked_by → users, checked_at, token, link_until, sent_at, sent_how, answer, answer_name, answer_how, answer_note, answer_at, answer_by → users |
| `assets` | id, name, machine_id → machines, date, cost, vat, used, rest, months, starts, money_id → accounts, gone, gone_for, gone_vat, gone_money → accounts, user_id → users, at |
| `attendance` | id, employee_id → employees, date, time_in, time_out, absent, note, source, user_id → users, at |
| `audit` | id, at, user_id → users, path, body, changes |
| `bills` | id, supplier_id → parties, po_id → purchase_orders, outwork_id → outwork, no, date, amount, diff, note, void_at, user_id → users, at, vat |
| `branches` | id, name, address, phone, active |
| `checklists` | id, name, points, percent, least, active |
| `commission_lines` | id, statement_id → commission_statements, user_id → users, invoice_id → invoices, order_id → orders, base, amount |
| `commission_rules` | id, user_id → users, starts, basis, rate, tiers, whole, min_margin, cap, bonus, note, made_by → users, at |
| `commission_statements` | id, user_id → users, month, amount, data, void, run_id → payruns, made_by → users, at |
| `complaints` | id, order_id → orders, item_id, delivery_id → deliveries, kind, qty, again, reason, status, todo, answer, user_id → users, at, done_by → users, done_at, key |
| `contacts` | id, party_id → parties, name, job, phone, email |
| `credit_notes` | id, invoice_id → invoices, no, customer_id → parties, date, net, vat, total, commission, code, reason, snapshot, jobs, uuid, sent, key, user_id → users, at |
| `days_off` | id, date, name |
| `deliveries` | id, customer_id → parties, status, date, place, driver_id → users, vehicle, cost, note, blind, left_at, got_at, got_name, got_note, key, user_id → users, at |
| `delivery_lines` | id, delivery_id → deliveries, order_id → orders, item_id, title, qty, boxes |
| `departments` | id, name, notes, active, lanes, hour_rate |
| `designs` | id, party_id → parties, title, kind, l, w, h, die_id → dies, notes, created |
| `dies` | id, name, kind, l, w, h, location, notes, created, tool, style, open_w, open_h, ups, sheet_w, sheet_h, gsm_min, gsm_max, party_id → parties, reuse, condition, cost, life, active |
| `employee_docs` | id, employee_id → employees, kind, number, issued, expires, note, active, user_id → users, at |
| `employees` | id, name, job, user_id → users, department_id → departments, branch_id → branches, shift_id → shifts, joined, leave_from, probation, left_on, left_why, phone, email, nationality, sos_name, sos_phone, person_no, bank, iban, notes, at |
| `estimates` | id, order_id → orders, item_id, no, template_version_id → template_versions, input, result, reasons, die_id → dies, qty, cost, price, user_id → users, at, checked_by → users, checked_at |
| `expenses` | id, date, category, amount, method, note, user_id → users, voided, vat, account_id → accounts, money_id → accounts, order_id → orders, void_date, key |
| `files` | id, kind, disk, party_id → parties, design_id → designs, die_id → dies, name, mime, size, has_thumb, user_id → users, at, quotation_id → quotations, activity_id → activities, order_id → orders, step_id → job_steps, delivery_id → deliveries, complaint_id → complaints, doc_id → employee_docs, lead_id → leads |
| `hr_rules` | id, starts, data, note, user_id → users, at |
| `inspections` | id, step_id → job_steps, list, points, sample, good, bad, rework, why, note, user_id → users, at |
| `invoice_jobs` | invoice_id → invoices, order_id → orders, sub, discount, net, extra, vat, total |
| `invoice_lines` | id, invoice_id → invoices, order_id → orders, item_id, qty, price |
| `invoices` | id, no, order_id → orders, customer_id → parties, date, net, vat, total, snapshot, uuid, sent, salesman_id → users, commission, void_date, void_reason, void_code, void_uuid, void_sent, key |
| `items` | id, order_id → orders, type, description, qty, spec, material_id → materials, material_qty, cost, price, manual_price, estimate_id → estimates |
| `job_results` | id, order_id → orders, data, reason, open, user_id → users, at |
| `job_steps` | id, order_id → orders, item_id, workflow_version_id → workflow_versions, no, name, kind, stage, after, operation_id → operations, department_id → departments, machine_id → machines, supplier_id → parties, user_id → users, die_id → dies, checklist_id → checklists, once, unit, plan_in, plan_out, plan_min, not_before, note, status, good, bad, worked, since, rework_of → job_steps |
| `journal_lines` | id, journal_id → journals, account_id → accounts, amount, party_id → parties |
| `journals` | id, date, src, src_id, part, note, user_id → users, at |
| `leads` | id, title, name, person, phone, email, source, notes, value, stage, lost_why, salesman_id → users, branch_id → branches, customer_id → parties, so_id → sales_orders, user_id → users, created, order_id → orders, at, key |
| `leave_adjust` | id, employee_id → employees, type_id → leave_types, days, date, note, user_id → users, at |
| `leave_types` | id, name, days_year, tiers, counts, active |
| `machine_stops` | id, machine_id → machines, kind, starts, till, reason, parts, cost, done_at, user_id → users, at |
| `machines` | id, name, kind, department_id → departments, branch_id → branches, status, max_w, max_h, min_w, min_h, print_w, print_h, gsm_min, gsm_max, colours, speed, setup_min, setup_waste, hour_rate, notes, active, hours_day |
| `manual_entries` | id, date, note, lines, kind, status, void_date, key, user_id → users, at |
| `material_rates` | id, material_id → materials, price, starts, user_id → users, at |
| `materials` | id, name, unit, min_qty, category, form, brand, gsm, width, height, roll_length, caliper, grain, coating, pack_qty, supplier_id → parties, active, owner_id → parties |
| `messages` | id, party_id → parties, from_customer, text, user_id → users, at, seen_at, key |
| `moves` | id, material_id → materials, kind, qty, value, payable, supplier_id → parties, order_id → orders, item_id, date, note, user_id → users, reversal_of → moves, place_id → places, line_id → stock_orders, receipt_id → receipts, bill_id → bills, of_move → moves, vat |
| `notices` | id, user_id → users, kind, key, info, link, state, over, at, seen_at |
| `offcut_uses` | id, offcut_id → offcuts, qty, order_id → orders, note, user_id → users, at |
| `offcuts` | id, material_id → materials, w, h, qty, place_id → places, condition, note, order_id → orders, user_id → users, at |
| `offers` | id, material_id → materials, supplier_id → parties, qty, price, lead_days, until, note, date, user_id → users |
| `op_rates` | id, operation_id → operations, supplier_id → parties, basis, setup, run, minimum, starts, note, user_id → users, at, machine_id → machines, from_qty, stopped |
| `operations` | id, name, department_id → departments, notes, active, machine_kind |
| `order_commission` | id, order_id → orders, second_id → users, second_share, none, allow, reason, user_id → users, at |
| `order_designs` | order_id → orders, design_id → designs |
| `orders` | id, customer_id → parties, title, status, date, due, discount, vat_rate, notes, designer_id → users, salesman_id → users, h_design, h_printing, h_finishing, branch_id → branches, so_id → sales_orders, quotation_id → quotations, changing, alert, route, route_for, held, urgent, pack_note |
| `outbox` | id, channel, kind, ref, party_id → parties, user_id → users, addr, subject, body, template, auto, status, tries, next_at, error, remote_id, key, by_id → users, at, done_at |
| `outwork` | id, order_id → orders, step_id → job_steps, supplier_id → parties, what, qty, unit, basis, price, due, goods, status, user_id → users, at |
| `outwork_moves` | id, outwork_id → outwork, kind, qty, good, bad, lost, reason, doc, void, key, date, user_id → users, at |
| `packs` | id, order_id → orders, item_id, qty, per_box, place, user_id → users, at |
| `parties` | id, kind, name, phone, address, city, emirate, tax_no, notes, opening, created, type, email, credit_limit, credit_days, salesman_id → users, services, lead_days, active, profit, blind, msg_email, msg_whatsapp, lang |
| `pay_items` | id, employee_id → employees, month, kind, amount, note, run_id → payruns, key, user_id → users, at |
| `pay_rates` | id, employee_id → employees, starts, basic, housing, transport, other, note, user_id → users, at |
| `paylines` | id, run_id → payruns, employee_id → employees, month, salary, net, data, pay_id → wage_pays |
| `payments` | id, party_id → parties, order_id → orders, direction, amount, method, date, note, user_id → users, voided, invoice_id → invoices, money_id → accounts, void_date, key |
| `payruns` | id, month, status, note, totals, net, posted, void_date, void_why, key, user_id → users, at |
| `places` | id, name, branch_id → branches, notes, active |
| `purchase_orders` | id, supplier_id → parties, status, date, note, user_id → users, at |
| `purchase_requests` | id, material_id → materials, qty, order_id → orders, note, status, line_id → stock_orders, user_id → users, at |
| `quotations` | id, so_id → sales_orders, no, data, cost, total, valid_until, user_id → users, at, replaced, token, sent_at, sent_how, accepted_at, accepted_name, accepted_how, accepted_note, accepted_jobs, accepted_by → users, refused_at, refused_why, refused_how |
| `receipts` | id, po_id → purchase_orders, doc, note, date, key, user_id → users, at |
| `requests` | id, employee_id → employees, kind, type_id → leave_types, starts, ends, hours, rate, time_in, time_out, reason, status, answer, decided_by → users, decided_at, run_id → payruns, user_id → users, at |
| `reservations` | id, order_id → orders, material_id → materials, qty, user_id → users, at |
| `role_caps` | role, caps |
| `sales_orders` | id, title, date, po, address_id → addresses, blind, repeat_of → sales_orders |
| `sessions` | token_hash, user_id → users, expires |
| `settings` | key, value |
| `shifts` | id, name, starts, ends, break_min, days, active |
| `statement_lines` | line_id → journal_lines, statement_id → statements |
| `statements` | id, account_id → accounts, date, balance, user_id → users, at |
| `status_log` | id, order_id → orders, status, user_id → users, at |
| `step_events` | id, step_id → job_steps, kind, good, bad, minutes, reason, machine_id → machines, artwork_id → artworks, key, date, user_id → users, at, machine_cost, wage_cost |
| `stock_orders` | id, material_id → materials, supplier_id → parties, order_id → orders, qty, date, expected, note, status, move_id → moves, user_id → users, po_id → purchase_orders, price, received, rejected |
| `targets` | id, user_id → users, starts, month, quarter, year |
| `template_versions` | id, template_id → templates, no, spec, user_id → users, at, checked_by → users, checked_at |
| `templates` | id, name, kind, notes, active |
| `tool_events` | id, die_id → dies, order_id → orders, kind, qty, note, date, user_id → users |
| `users` | id, username, name, role, party_id → parties, commission, target, pass, active, branch_id → branches, department_id → departments, email, lang, money, mutes, mails |
| `vat_rates` | id, starts, rate, note, user_id → users |
| `views` | id, user_id → users, name, url |
| `wage_pays` | id, run_id → payruns, date, money_id → accounts, amount, void_date, key, user_id → users, at |
| `workflow_versions` | id, workflow_id → workflows, no, spec, user_id → users, at |
| `workflows` | id, name, fits, active |

`templates`, `estimates`: `spec`, `input`, `result` and `reasons` hold JSON. Versions are never edited; only `checked_by` and `checked_at` are filled in later.

`sales_orders` is an order of a customer; each row of `orders` is one job in it. `quotations.data` is the frozen copy the customer sees; only sending, answers and `token` are filled in later. `approvals.data` holds what is saved after the last yes.

A job card is the job's own copy of a workflow, so changing the workflow never changes a released card. `orders.route` is empty, `draft` or `released`.

Stock on hand is always the sum of `moves`; `reservations` only say what is promised. `stock_orders` are the lines of `purchase_orders`. A `bills` row is a supplier invoice for goods (`po_id`) or for outside work (`outwork_id`). `offcuts` and `packs` have no value in the books. `deliveries.place` is a copy of the address, so a later change of the address does not change old notes.

The books are `journals` and `journal_lines` (above zero debit, below zero credit); each points to its record with `src`, `src_id` and `part`, and triggers refuse changes. `invoice_jobs` splits an invoice over its jobs. `credit_notes.jobs`, `manual_entries.lines` and `job_results.data` hold JSON.

`notices` are the alerts of each person; `over` = 1 when the reason is gone. `outbox` keeps every message to a customer or colleague; `next_at` is in milliseconds. `api_keys` stores only a fingerprint of each key. `views` are saved reports. `messages` is the conversation with a customer.

## Planned

Tables for later phases are designed at the start of each phase, not created in advance. Nothing is planned for phase 9 so far.
