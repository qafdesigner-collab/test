# Database, version 4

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
| `audit` | id, at, user_id → users, path, body, changes |
| `branches` | id, name, address, phone, active |
| `contacts` | id, party_id → parties, name, job, phone, email |
| `departments` | id, name, notes, active |
| `designs` | id, party_id → parties, title, kind, l, w, h, die_id → dies, notes, created |
| `dies` | id, name, kind, l, w, h, location, notes, created, tool, style, open_w, open_h, ups, sheet_w, sheet_h, gsm_min, gsm_max, party_id → parties, reuse, condition, cost, life, active |
| `estimates` | id, order_id → orders, item_id, no, template_version_id → template_versions, input, result, reasons, die_id → dies, qty, cost, price, user_id → users, at, checked_by → users, checked_at |
| `expenses` | id, date, category, amount, method, note, user_id → users, voided |
| `files` | id, kind, disk, party_id → parties, design_id → designs, die_id → dies, name, mime, size, has_thumb, user_id → users, at |
| `invoices` | id, no, order_id → orders, customer_id → parties, date, net, vat, total, snapshot, uuid, sent, salesman_id → users, commission, void_date, void_reason, void_code, void_uuid, void_sent |
| `items` | id, order_id → orders, type, description, qty, spec, material_id → materials, material_qty, cost, price, manual_price, estimate_id → estimates |
| `machines` | id, name, kind, department_id → departments, branch_id → branches, status, max_w, max_h, min_w, min_h, print_w, print_h, gsm_min, gsm_max, colours, speed, setup_min, setup_waste, hour_rate, notes, active |
| `material_rates` | id, material_id → materials, price, starts, user_id → users, at |
| `materials` | id, name, unit, min_qty, category, form, brand, gsm, width, height, roll_length, caliper, grain, coating, pack_qty, supplier_id → parties, active |
| `moves` | id, material_id → materials, kind, qty, value, payable, supplier_id → parties, order_id → orders, item_id, date, note, user_id → users, reversal_of → moves |
| `op_rates` | id, operation_id → operations, supplier_id → parties, basis, setup, run, minimum, starts, note, user_id → users, at, machine_id → machines, from_qty, stopped |
| `operations` | id, name, department_id → departments, notes, active, machine_kind |
| `order_designs` | order_id → orders, design_id → designs |
| `orders` | id, customer_id → parties, title, status, date, due, discount, vat_rate, notes, designer_id → users, salesman_id → users, h_design, h_printing, h_finishing, branch_id → branches |
| `parties` | id, kind, name, phone, address, city, emirate, tax_no, notes, opening, created, type, email, credit_limit, credit_days, salesman_id → users, services, lead_days, active |
| `payments` | id, party_id → parties, order_id → orders, direction, amount, method, date, note, user_id → users, voided |
| `role_caps` | role, caps |
| `sessions` | token_hash, user_id → users, expires |
| `settings` | key, value |
| `status_log` | id, order_id → orders, status, user_id → users, at |
| `stock_orders` | id, material_id → materials, supplier_id → parties, order_id → orders, qty, date, expected, note, status, move_id → moves, user_id → users |
| `template_versions` | id, template_id → templates, no, spec, user_id → users, at, checked_by → users, checked_at |
| `templates` | id, name, kind, notes, active |
| `tool_events` | id, die_id → dies, order_id → orders, kind, qty, note, date, user_id → users |
| `users` | id, username, name, role, party_id → parties, commission, target, pass, active, branch_id → branches, department_id → departments |

`templates`, `estimates`: `spec`, `input`, `result` and `reasons` hold JSON. Versions are never edited; only `checked_by` and `checked_at` are filled in later.

## Planned

Tables for later phases are designed at the start of each phase, not created in advance. Phase 3: leads, addresses, approvals, quotation versions, jobs per order.
