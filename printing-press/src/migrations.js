/* Additive upgrades. Entry i takes the database from version i+2 to i+3; version 2 is SCHEMA in db.js.
   Never edit an entry that has been released: add a new one. db.js saves a copy of the database first. */
const OPERATIONS = ['Artwork and prepress', 'Plate making', 'Offset printing', 'Digital printing', 'UV printing', 'Flex printing', 'Lamination', 'Foiling', 'Spot UV', 'Embossing', 'Die making', 'Die cutting', 'Creasing', 'Cutting', 'Folding', 'Pasting', 'Handle fixing', 'Cup forming', 'Gathering', 'Binding', 'Trimming', 'Inspection', 'Packing', 'Delivery'];
const DEPARTMENTS = ['Design', 'Printing', 'Finishing', 'Stores', 'Sales', 'Accounts', 'Delivery'];
const seed = (table, names) => `INSERT INTO ${table}(name) VALUES ${names.map(x => `('${x}')`).join(',')};`;

/* Starting product templates for upgrade 4. Sizes, flaps and waste are examples: each template shows as "not checked" until someone at the press confirms it.
   Fields are named by a short code used in the formulas. Numbers in ops are operation ids seeded by upgrade 3. */
const F = (k, label, def, o = {}) => ({ k, label, unit: 'cm', def, ...o }), NONE = { unit: '' };
const sheet = (k, name, w, h, o = {}) => ({ k, name, kind: 'sheet', w, h, bleed: 0.3, gap: 0, gripper: 1, front: 4, back: 0, ...o });
const STEP = { art: ['Artwork', [1], 'once'], plate: ['Plates', [2], 'sheet', { only: [3] }], print: ['Printing', [3, 4], 'sheet', { print: true, waste: 3, setup: 50 }], lam: ['Lamination', [7], 'sheet', { waste: 1 }], foil: ['Foiling', [8], 'sheet', { waste: 2 }], uv: ['Spot UV', [9], 'sheet', { waste: 1 }], emb: ['Embossing', [10], 'sheet', { waste: 1 }],
  die: ['New die', [11], 'once', { tool: true }], cutdie: ['Die cutting', [12], 'sheet', { waste: 2, setup: 20 }], cut: ['Cutting', [14], 'sheet'], fold: ['Folding', [15], 'piece', { waste: 1 }], paste: ['Pasting', [16], 'piece', { waste: 2 }], handle: ['Handle fixing', [17], 'product', { waste: 1 }], cup: ['Cup forming', [18], 'product', { waste: 3 }],
  gather: ['Gathering', [19], 'product'], bind: ['Binding', [20], 'product', { waste: 2 }], trim: ['Trimming', [21], 'product'], flex: ['Printing', [6, 5], 'sheet', { print: true, waste: 2 }], pack: ['Packing', [23], 'product'], deliver: ['Delivery', [24], 'once'] };
// x: 'name', 'name?' (off until ticked) or 'name+' (on until unticked); part: which part it works on; more: extra settings
const steps = list => list.map(([x, part, more], i) => { const [name, ops, level, o] = STEP[x.replace(/[?+]$/, '')]; return { k: `s${i + 1}`, name, ops, level, ...level === 'sheet' || level === 'piece' ? { part: part ?? 'p1' } : {}, ...o, ...x.endsWith('?') ? { optional: 'off' } : x.endsWith('+') ? { optional: 'on' } : {}, ...more }; });
const SIDES = F('LS', 'Laminated sides', 1, { ...NONE, choices: [[1, 'One side'], [2, 'Both sides']] }), LAM = { times: 'LS' };
const flat = (w, h, back) => ({ fields: [F('W', 'Width', w), F('H', 'Height', h), SIDES], parts: [sheet('p1', 'Sheet', 'W', 'H', { back, mixed: true })], steps: steps([['art?'], ['plate'], ['print'], ['lam?', 'p1', LAM], ['foil?'], ['uv?'], ['cut'], ['fold?'], ['pack?'], ['deliver?']]) });
const STARTERS_4 = [
  ['Flyer or leaflet', 'Brochure', flat(14.8, 21, 4)],
  ['Business card', 'Business card', flat(9, 5.5, 4)],
  ['Folding box, straight tuck', 'Box', { fields: [F('L', 'Length', 10), F('W', 'Width', 5), F('H', 'Height', 15), F('G', 'Glue flap', 1.5), F('T', 'Tuck flap', 1.5)], die: { kind: 'Box', style: 'Straight tuck', l: 'L', w: 'W', h: 'H' },
    parts: [sheet('p1', 'Box', '2*(L+W)+G', 'H+2*(W+T)', { die: true, gap: 0.3, bleed: 0 })], steps: steps([['art?'], ['plate'], ['print'], ['lam?'], ['foil?'], ['uv?'], ['emb?'], ['die'], ['cutdie'], ['paste'], ['pack?'], ['deliver?']]) }],
  ['Paper bag', 'Bag', { fields: [F('W', 'Width', 24), F('G', 'Side depth', 10), F('H', 'Height', 32), F('S', 'Glue seam', 2), F('T', 'Top fold', 4), F('B', 'Extra for the bottom', 2), F('HN', 'Handles', 1, { ...NONE, choices: [[0, 'Without'], [1, 'With']] })], die: { kind: 'Bag', style: 'One piece', l: 'W', w: 'G', h: 'H' },
    parts: [sheet('p1', 'Bag', '2*(W+G)+S', 'H+T+G/2+B', { die: true, bleed: 0 }), { k: 'p2', name: 'Handles', kind: 'count', pieces: '2', when: 'HN' }], steps: steps([['art?'], ['plate'], ['print'], ['lam?'], ['foil?'], ['die'], ['cutdie'], ['paste'], ['handle', null, { when: 'HN' }], ['pack?'], ['deliver?']]) }],
  ['Paper cup', 'Other', { fields: [F('W', 'Side wall width, from the die line', 24), F('H', 'Side wall height, from the die line', 10), F('D', 'Bottom piece width', 7)],
    parts: [sheet('p1', 'Side wall', 'W', 'H', { gap: 0.3, bleed: 0 }), { k: 'p2', name: 'Bottom', kind: 'roll', w: 'D', h: 'D', bleed: 0, gap: 0.2 }], steps: steps([['art?'], ['plate'], ['print'], ['cutdie'], ['cup'], ['pack+'], ['deliver?']]) }],
  ['Book or catalogue', 'Book', { fields: [F('P', 'Pages without cover', 64, { ...NONE, int: true, min: 2 }), F('W', 'Width', 14.8), F('H', 'Height', 21), F('S', 'Spine', 0.5)],
    parts: [sheet('p1', 'Inside pages', 'W', 'H', { pieces: 'ceil(P/2)', kinds: 'ceil(P/2)', back: 4 }), sheet('p2', 'Cover', '2*W+S', 'H')], steps: steps([['art?'], ['plate'], ['print'], ['plate', 'p2', { name: 'Cover plates' }], ['print', 'p2', { name: 'Cover printing' }], ['lam?', 'p2'], ['gather'], ['bind'], ['trim'], ['pack?'], ['deliver?']]) }],
  ['Bill book', 'Bill book', { fields: [F('W', 'Width', 14.8), F('H', 'Height', 21), F('N', 'Sets in a book', 50, { ...NONE, int: true, min: 1 }), F('C', 'Copies in a set', 2, { ...NONE, int: true, min: 1 })],
    parts: [sheet('p1', 'Sheets', 'W', 'H', { pieces: 'N*C', kinds: 'C', bleed: 0, front: 1 })], steps: steps([['art?'], ['plate'], ['print'], ['cut'], ['gather'], ['bind'], ['pack?'], ['deliver?']]) }],
  ['Label or sticker', 'Label or sticker', { fields: [F('W', 'Width', 5), F('H', 'Height', 5)], die: { kind: 'Label or sticker', style: '', l: 'W', w: 'H', h: '0' }, parts: [sheet('p1', 'Label', 'W', 'H', { bleed: 0.1, gap: 0.2, die: true })], steps: steps([['art?'], ['plate'], ['print'], ['lam?'], ['die'], ['cutdie'], ['pack?'], ['deliver?']]) }],
  ['Banner', 'Banner', { fields: [F('W', 'Width', 3, { unit: 'm' }), F('H', 'Height', 1, { unit: 'm' })], parts: [{ k: 'p1', name: 'Banner', kind: 'roll', w: 'W*100', h: 'H*100', bleed: 0, gap: 0, margin: 0, panels: true, overlap: 2 }], steps: steps([['art?'], ['flex'], ['pack?'], ['deliver?']]) }],
  ['Printing only', 'Other', { fields: [F('W', 'Width', 50), F('H', 'Height', 35)], parts: [sheet('p1', 'Sheet', 'W', 'H', { bleed: 0 })], steps: steps([['plate'], ['print'], ['deliver?']]) }],
];
const words = s => [...s.fields.flatMap(f => [f.label, ...(f.choices ?? []).map(c => c[1])]), ...s.parts.map(p => p.name), ...s.steps.map(x => x.name), s.die?.style].filter(Boolean);
export const TEMPLATE_WORDS = STARTERS_4.flatMap(([name, , spec]) => [name, ...words(spec)]);
export const SEEDED = [...OPERATIONS, ...DEPARTMENTS, 'Main branch'];

/* Starting workflows and quality checklists for upgrade 6, all examples to be changed on their own pages.
   use: '' always; 'on' or 'off': when the cost sheet has this work, and ticked or not for a job priced without a cost sheet. Numbers in ops are operation ids seeded by upgrade 3. */
const FLOW = { art: ['Artwork', 'design', [], { kind: 'artwork' }], plate: ['Plates', 'printing', [2], { once: true, use: 'on' }], print: ['Printing', 'printing', [3, 4]], cplate: ['Cover plates', 'printing', [2], { once: true, use: 'on' }], cprint: ['Cover printing', 'printing', [3, 4]], flex: ['Printing', 'printing', [6, 5]],
  lam: ['Lamination', 'finishing', [7], { use: 'off' }], foil: ['Foiling', 'finishing', [8], { use: 'off' }], uv: ['Spot UV', 'finishing', [9], { use: 'off' }], emb: ['Embossing', 'finishing', [10], { use: 'off' }], die: ['New die', 'finishing', [11], { once: true, use: 'off' }], cutdie: ['Die cutting', 'finishing', [12]], cut: ['Cutting', 'finishing', [14], { use: 'on' }], fold: ['Folding', 'finishing', [15], { use: 'off' }],
  paste: ['Pasting', 'finishing', [16]], handle: ['Handle fixing', 'finishing', [17], { use: 'on' }], cup: ['Cup forming', 'finishing', [18]], gather: ['Gathering', 'finishing', [19], { use: 'off' }], bind: ['Binding', 'finishing', [20], { use: 'off' }], trim: ['Trimming', 'finishing', [21], { use: 'on' }], eyelet: ['Eyelets and edges', 'finishing', [], { use: 'on' }], check: ['Quality check', 'finishing', [22], { kind: 'check' }], pack: ['Packing', 'finishing', [23]] };
// 'name', 'name!' (for this product always used) or 'name<a+b' (after a and b instead of after the step before it)
const flow = (list, text) => { const ks = {}, rows = text.split(' ').map((x, i) => { const [, k, must, after] = /^(\w+)(!?)(?:<(.*))?$/.exec(x); ks[k] = `s${i + 1}`; return [k, must, after?.split('+')]; });
  return rows.map(([k, must, after], i) => { const [name, stage, ops, o = {}] = FLOW[k]; return { k: ks[k], name, kind: 'work', stage, ops, after: after ? after.map(x => ks[x]) : i ? [`s${i}`] : [], use: '', ...o, ...must && { use: '' }, ...o.kind === 'check' && { list } }; }); };
const FLOWS_6 = [
  ['General printing', 't1 t2 t7 t8 qoffset qdigital qother', flow(1, 'art plate print lam foil uv die<art cutdie<uv+die cut fold gather bind check pack')],
  ['Box', 't3 qpackaging', flow(2, 'art plate print lam foil uv emb die<art cutdie<emb+die paste check pack')],
  ['Paper bag', 't4', flow(3, 'art plate print lam foil die<art cutdie<foil+die paste handle check pack')],
  ['Paper cup', 't5', flow(4, 'art plate print cutdie cup check pack')],
  ['Book', 't6', flow(5, 'art plate print fold cplate<art cprint lam gather<fold bind!<gather+lam trim check pack')],
  ['Banner and UV', 't9 qflex', flow(6, 'art flex eyelet check pack')],
  ['Printing only', 't10', flow(1, 'art plate print check')],
];
FLOWS_6[0][2].find(x => x.name === 'Die cutting').use = 'off';
const COMMON = ['Matches the approved artwork', 'Colours are right and even', 'Size is right'];
const LISTS_6 = [['Printed sheets', [...COMMON, 'No marks, scratches or set-off']], ['Boxes', [...COMMON, 'Creases fold cleanly', 'Glue holds', 'Closes and stands correctly']], ['Bags', [...COMMON, 'Glue holds', 'Handles are firm']], ['Cups', [...COMMON, 'No leak after filling with water', 'Rim is smooth']], ['Books', [...COMMON, 'Pages are in order', 'Binding is firm', 'Trimmed straight']], ['Banners', [...COMMON, 'Edges and eyelets are firm']]];
const q = x => String(x).replaceAll("'", "''");
export const FLOW_WORDS = [...FLOWS_6.map(x => x[0]), ...Object.values(FLOW).map(x => x[0]), ...LISTS_6.flatMap(([name, points]) => [name, ...points])];

/* A starting chart of accounts for upgrade 8, an example for the accountant to change. key: the accounts the system posts to by itself. */
export const ACCOUNTS_8 = [
  [1000, 'Cash', 'asset', 'cash', 1], [1010, 'Petty cash', 'asset', 'petty', 1], [1020, 'Bank', 'asset', 'bank', 1], [1100, 'Customers', 'asset', 'customers'], [1200, 'Stock of materials', 'asset', 'stock'], [1300, 'VAT paid to suppliers', 'asset', 'vat_in'],
  [1500, 'Machines and equipment', 'asset', 'assets'], [1590, 'Machines: value used up', 'asset', 'worn'], [2000, 'Suppliers', 'liability', 'suppliers'], [2100, 'VAT charged to customers', 'liability', 'vat_out'], [2300, 'Loans', 'liability', null],
  [3000, 'Owner’s money', 'equity', 'owner'], [3100, 'Starting balances', 'equity', 'opening'], [4000, 'Sales', 'income', 'sales'], [4100, 'Other income', 'income', 'other_income'],
  [5000, 'Materials used', 'cost', 'materials'], [5100, 'Outside work', 'cost', 'outside'], [5200, 'Stock losses and differences', 'cost', 'losses'],
  [6000, 'Salaries', 'expense', null], [6010, 'Rent', 'expense', null], [6020, 'Electricity and water', 'expense', null], [6030, 'Maintenance', 'expense', null], [6040, 'Transport', 'expense', null], [6050, 'Marketing', 'expense', null], [6060, 'Packing materials', 'expense', null], [6070, 'Bank charges', 'expense', null], [6900, 'Loss of value of machines', 'expense', 'wear'], [6990, 'Other', 'expense', 'other'],
];

export const MIGRATIONS = [
  // 3: branches, departments, machines, operations and rates, contacts, richer customers and materials, change log
  `CREATE TABLE branches(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, address TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1);
  CREATE TABLE departments(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, notes TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1);
  CREATE TABLE operations(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, department_id INTEGER REFERENCES departments(id), notes TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1);
  ${seed('branches', ['Main branch'])}${seed('departments', DEPARTMENTS)}${seed('operations', OPERATIONS)}
  CREATE TABLE users_new(
    id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL, role TEXT NOT NULL,
    party_id INTEGER REFERENCES parties(id), commission REAL NOT NULL DEFAULT 0, target INTEGER NOT NULL DEFAULT 0,
    pass TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1,
    branch_id INTEGER REFERENCES branches(id), department_id INTEGER REFERENCES departments(id));
  INSERT INTO users_new(id,username,name,role,party_id,commission,target,pass,active) SELECT id,username,name,role,party_id,commission,target,pass,active FROM users;
  DROP TABLE users;
  ALTER TABLE users_new RENAME TO users;
  CREATE TABLE role_caps(role TEXT PRIMARY KEY, caps TEXT NOT NULL);
  CREATE TABLE machines(
    id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, department_id INTEGER REFERENCES departments(id), branch_id INTEGER REFERENCES branches(id),
    status TEXT NOT NULL DEFAULT 'working', max_w REAL, max_h REAL, min_w REAL, min_h REAL, print_w REAL, print_h REAL, gsm_min REAL, gsm_max REAL,
    colours INTEGER, speed REAL, setup_min REAL, setup_waste INTEGER, hour_rate INTEGER, notes TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1);
  -- Rates are never edited: a new price is a new row, so old prices stay on record. run is in millionths of the currency.
  CREATE TABLE op_rates(
    id INTEGER PRIMARY KEY, operation_id INTEGER NOT NULL REFERENCES operations(id), supplier_id INTEGER REFERENCES parties(id), basis TEXT NOT NULL,
    setup INTEGER NOT NULL DEFAULT 0, run INTEGER NOT NULL DEFAULT 0, minimum INTEGER NOT NULL DEFAULT 0, starts TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '', user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL);
  CREATE TABLE contacts(id INTEGER PRIMARY KEY, party_id INTEGER NOT NULL REFERENCES parties(id), name TEXT NOT NULL, job TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '');
  ALTER TABLE parties ADD COLUMN type TEXT NOT NULL DEFAULT '';
  ALTER TABLE parties ADD COLUMN email TEXT NOT NULL DEFAULT '';
  ALTER TABLE parties ADD COLUMN credit_limit INTEGER;
  ALTER TABLE parties ADD COLUMN credit_days INTEGER;
  ALTER TABLE parties ADD COLUMN salesman_id INTEGER REFERENCES users(id);
  ALTER TABLE parties ADD COLUMN services TEXT NOT NULL DEFAULT '';
  ALTER TABLE parties ADD COLUMN lead_days INTEGER;
  ALTER TABLE parties ADD COLUMN active INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE orders ADD COLUMN branch_id INTEGER REFERENCES branches(id);
  UPDATE orders SET branch_id=1;
  ALTER TABLE materials ADD COLUMN category TEXT NOT NULL DEFAULT '';
  ALTER TABLE materials ADD COLUMN form TEXT NOT NULL DEFAULT 'other';
  ALTER TABLE materials ADD COLUMN brand TEXT NOT NULL DEFAULT '';
  ALTER TABLE materials ADD COLUMN gsm REAL;
  ALTER TABLE materials ADD COLUMN width REAL;
  ALTER TABLE materials ADD COLUMN height REAL;
  ALTER TABLE materials ADD COLUMN roll_length REAL;
  ALTER TABLE materials ADD COLUMN caliper REAL;
  ALTER TABLE materials ADD COLUMN grain TEXT NOT NULL DEFAULT '';
  ALTER TABLE materials ADD COLUMN coating TEXT NOT NULL DEFAULT '';
  ALTER TABLE materials ADD COLUMN pack_qty REAL;
  ALTER TABLE materials ADD COLUMN supplier_id INTEGER REFERENCES parties(id);
  ALTER TABLE materials ADD COLUMN active INTEGER NOT NULL DEFAULT 1;
  CREATE TABLE audit(id INTEGER PRIMARY KEY, at TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), path TEXT NOT NULL, body TEXT NOT NULL, changes TEXT NOT NULL);
  CREATE INDEX i_audit ON audit(path);
  CREATE INDEX i_contacts ON contacts(party_id);
  CREATE INDEX i_orders_customer ON orders(customer_id);
  CREATE INDEX i_log ON status_log(order_id);`,
  // 4: product templates, estimates with versions, material prices, quantity tiers, tooling details
  `ALTER TABLE operations ADD COLUMN machine_kind TEXT NOT NULL DEFAULT '';
  ${Object.entries({ 2: 'Plate setter', 3: 'Offset press', 4: 'Digital press', 5: 'UV flatbed', 6: 'Flex printer', 7: 'Lamination', 8: 'Foiling', 12: 'Die cutting', 14: 'Cutting', 15: 'Folding', 16: 'Pasting', 17: 'Bag making', 18: 'Cup forming', 20: 'Binding' }).map(([id, kind]) => `UPDATE operations SET machine_kind='${kind}' WHERE id=${id};`).join('')}
  ALTER TABLE op_rates ADD COLUMN machine_id INTEGER REFERENCES machines(id);
  ALTER TABLE op_rates ADD COLUMN from_qty REAL NOT NULL DEFAULT 0;
  ALTER TABLE op_rates ADD COLUMN stopped INTEGER NOT NULL DEFAULT 0;
  -- Like op_rates: a new price is a new row. price is in millionths of the currency for one stock unit.
  CREATE TABLE material_rates(id INTEGER PRIMARY KEY, material_id INTEGER NOT NULL REFERENCES materials(id), price INTEGER NOT NULL, starts TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL);
  CREATE TABLE templates(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1);
  -- A version is never edited: saving a template adds one. checked_by is the person who confirmed its sizes and waste.
  CREATE TABLE template_versions(id INTEGER PRIMARY KEY, template_id INTEGER NOT NULL REFERENCES templates(id), no INTEGER NOT NULL, spec TEXT NOT NULL, user_id INTEGER REFERENCES users(id), at TEXT NOT NULL,
    checked_by INTEGER REFERENCES users(id), checked_at TEXT, UNIQUE(template_id, no));
  -- Never edited either: input, rates, formulas and result stay as they were. item_id has no link so that history survives deleting the item.
  CREATE TABLE estimates(id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id), item_id INTEGER, no INTEGER NOT NULL, template_version_id INTEGER NOT NULL REFERENCES template_versions(id),
    input TEXT NOT NULL, result TEXT NOT NULL, reasons TEXT NOT NULL, die_id INTEGER REFERENCES dies(id), qty INTEGER NOT NULL, cost INTEGER NOT NULL, price INTEGER NOT NULL,
    user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL, checked_by INTEGER REFERENCES users(id), checked_at TEXT);
  ALTER TABLE items ADD COLUMN estimate_id INTEGER REFERENCES estimates(id);
  ALTER TABLE dies ADD COLUMN tool TEXT NOT NULL DEFAULT 'die';
  ALTER TABLE dies ADD COLUMN style TEXT NOT NULL DEFAULT '';
  ALTER TABLE dies ADD COLUMN open_w REAL;
  ALTER TABLE dies ADD COLUMN open_h REAL;
  ALTER TABLE dies ADD COLUMN ups INTEGER;
  ALTER TABLE dies ADD COLUMN sheet_w REAL;
  ALTER TABLE dies ADD COLUMN sheet_h REAL;
  ALTER TABLE dies ADD COLUMN gsm_min REAL;
  ALTER TABLE dies ADD COLUMN gsm_max REAL;
  ALTER TABLE dies ADD COLUMN party_id INTEGER REFERENCES parties(id);
  ALTER TABLE dies ADD COLUMN reuse TEXT NOT NULL DEFAULT 'any';
  ALTER TABLE dies ADD COLUMN condition TEXT NOT NULL DEFAULT 'good';
  ALTER TABLE dies ADD COLUMN cost INTEGER;
  ALTER TABLE dies ADD COLUMN life INTEGER;
  ALTER TABLE dies ADD COLUMN active INTEGER NOT NULL DEFAULT 1;
  CREATE TABLE tool_events(id INTEGER PRIMARY KEY, die_id INTEGER NOT NULL REFERENCES dies(id), order_id INTEGER REFERENCES orders(id), kind TEXT NOT NULL, qty INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', date TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id));
  CREATE INDEX i_material_rates ON material_rates(material_id);
  CREATE INDEX i_estimates ON estimates(order_id);
  CREATE INDEX i_tool_events ON tool_events(die_id);
  ${STARTERS_4.map(([name, kind, spec], i) => `INSERT INTO templates(id,name,kind) VALUES(${i + 1},'${name}','${kind}');INSERT INTO template_versions(template_id,no,spec,at) VALUES(${i + 1},1,'${JSON.stringify(spec)}','');`).join('')}`,
  // 5: several jobs in one order, quotation versions, approvals, leads and follow-ups, several addresses
  `CREATE TABLE addresses(id INTEGER PRIMARY KEY, party_id INTEGER NOT NULL REFERENCES parties(id), label TEXT NOT NULL, address TEXT NOT NULL, city TEXT NOT NULL DEFAULT '', person TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1);
  -- One order of a customer. Its jobs are rows of the orders table, which keep their own stage, designer, dates and costs. Customer, branch and salesman are the same on all jobs of an order.
  CREATE TABLE sales_orders(id INTEGER PRIMARY KEY, title TEXT NOT NULL, date TEXT NOT NULL, po TEXT NOT NULL DEFAULT '', address_id INTEGER REFERENCES addresses(id), blind INTEGER NOT NULL DEFAULT 0, repeat_of INTEGER REFERENCES sales_orders(id));
  INSERT INTO sales_orders(id,title,date) SELECT id,title,date FROM orders;
  -- data is what the customer sees and is never edited; cost is ours and never shown to them. accepted_jobs lists the jobs they agreed to.
  CREATE TABLE quotations(id INTEGER PRIMARY KEY, so_id INTEGER NOT NULL REFERENCES sales_orders(id), no INTEGER NOT NULL, data TEXT NOT NULL, cost INTEGER NOT NULL, total INTEGER NOT NULL, valid_until TEXT NOT NULL DEFAULT '',
    user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL, replaced INTEGER NOT NULL DEFAULT 0, token TEXT UNIQUE, sent_at TEXT, sent_how TEXT NOT NULL DEFAULT '',
    accepted_at TEXT, accepted_name TEXT NOT NULL DEFAULT '', accepted_how TEXT NOT NULL DEFAULT '', accepted_note TEXT NOT NULL DEFAULT '', accepted_jobs TEXT NOT NULL DEFAULT '[]', accepted_by INTEGER REFERENCES users(id),
    refused_at TEXT, refused_why TEXT NOT NULL DEFAULT '', UNIQUE(so_id, no));
  ALTER TABLE orders ADD COLUMN so_id INTEGER REFERENCES sales_orders(id);
  UPDATE orders SET so_id=id;
  -- quotation_id: the version the customer agreed to. changing: why an agreed job was opened again. alert: things to check before quoting, as JSON.
  ALTER TABLE orders ADD COLUMN quotation_id INTEGER REFERENCES quotations(id);
  ALTER TABLE orders ADD COLUMN changing TEXT NOT NULL DEFAULT '';
  ALTER TABLE orders ADD COLUMN alert TEXT NOT NULL DEFAULT '[]';
  CREATE TABLE approvals(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, order_id INTEGER REFERENCES orders(id), quotation_id INTEGER REFERENCES quotations(id), info TEXT NOT NULL, data TEXT NOT NULL DEFAULT 'null', reason TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open', user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL);
  CREATE TABLE approval_steps(id INTEGER PRIMARY KEY, approval_id INTEGER NOT NULL REFERENCES approvals(id), no INTEGER NOT NULL, role TEXT NOT NULL, user_id INTEGER REFERENCES users(id), at TEXT, ok INTEGER, note TEXT NOT NULL DEFAULT '');
  CREATE TABLE leads(id INTEGER PRIMARY KEY, title TEXT NOT NULL, name TEXT NOT NULL, person TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', value INTEGER NOT NULL DEFAULT 0,
    stage TEXT NOT NULL DEFAULT 'new', lost_why TEXT NOT NULL DEFAULT '', salesman_id INTEGER REFERENCES users(id), branch_id INTEGER REFERENCES branches(id), customer_id INTEGER REFERENCES parties(id), so_id INTEGER REFERENCES sales_orders(id), user_id INTEGER NOT NULL REFERENCES users(id), created TEXT NOT NULL);
  -- done_at empty: still to do. place: only if the person chose to add where they were.
  CREATE TABLE activities(id INTEGER PRIMARY KEY, lead_id INTEGER REFERENCES leads(id), party_id INTEGER REFERENCES parties(id), kind TEXT NOT NULL, note TEXT NOT NULL, due TEXT NOT NULL DEFAULT '', done_at TEXT, result TEXT NOT NULL DEFAULT '', place TEXT NOT NULL DEFAULT '',
    user_id INTEGER NOT NULL REFERENCES users(id), created_by INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL);
  ALTER TABLE parties ADD COLUMN profit REAL;
  ALTER TABLE parties ADD COLUMN blind INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE files_new(
    id INTEGER PRIMARY KEY, kind TEXT NOT NULL, disk TEXT NOT NULL,
    party_id INTEGER REFERENCES parties(id), design_id INTEGER REFERENCES designs(id), die_id INTEGER REFERENCES dies(id),
    name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, has_thumb INTEGER NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL,
    quotation_id INTEGER REFERENCES quotations(id), activity_id INTEGER REFERENCES activities(id));
  INSERT INTO files_new(id,kind,disk,party_id,design_id,die_id,name,mime,size,has_thumb,user_id,at) SELECT id,kind,disk,party_id,design_id,die_id,name,mime,size,has_thumb,user_id,at FROM files;
  DROP TABLE files;
  ALTER TABLE files_new RENAME TO files;
  CREATE INDEX i_files ON files(design_id);
  CREATE INDEX i_orders_so ON orders(so_id);
  CREATE INDEX i_quotations ON quotations(so_id);
  CREATE INDEX i_approvals ON approvals(status);
  CREATE INDEX i_activities ON activities(due);
  CREATE INDEX i_addresses ON addresses(party_id);`,
  // 6: artwork approval, workflows, job cards with steps, quality checks, machine calendar and repairs
  `-- A version of the artwork of one job. The file and its number never change; a new file is a new version. answer: 'yes' or 'changes'.
  CREATE TABLE artworks(id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id), no INTEGER NOT NULL, file_id INTEGER NOT NULL REFERENCES files(id), user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL,
    checks TEXT NOT NULL DEFAULT '[]', checked_by INTEGER REFERENCES users(id), checked_at TEXT, token TEXT UNIQUE, link_until TEXT NOT NULL DEFAULT '', sent_at TEXT, sent_how TEXT NOT NULL DEFAULT '',
    answer TEXT NOT NULL DEFAULT '', answer_name TEXT NOT NULL DEFAULT '', answer_how TEXT NOT NULL DEFAULT '', answer_note TEXT NOT NULL DEFAULT '', answer_at TEXT, answer_by INTEGER REFERENCES users(id), UNIQUE(order_id, no));
  CREATE TABLE artwork_notes(id INTEGER PRIMARY KEY, artwork_id INTEGER NOT NULL REFERENCES artworks(id), user_id INTEGER NOT NULL REFERENCES users(id), text TEXT NOT NULL, at TEXT NOT NULL);
  CREATE TABLE checklists(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, points TEXT NOT NULL, percent REAL NOT NULL DEFAULT 0, least INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1);
  -- fits: products that use it: t and a template id, or q and a quick price type.
  CREATE TABLE workflows(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, fits TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1);
  -- Never edited: saving a workflow adds a version, and job cards keep their own copy of the steps.
  CREATE TABLE workflow_versions(id INTEGER PRIMARY KEY, workflow_id INTEGER NOT NULL REFERENCES workflows(id), no INTEGER NOT NULL, spec TEXT NOT NULL, user_id INTEGER REFERENCES users(id), at TEXT NOT NULL, UNIQUE(workflow_id, no));
  -- One step of a job card. after: ids of the steps before it, as JSON. good, bad and worked are the sums of its events. since: clock running from (ms). rework_of: the quality check that sent pieces back.
  CREATE TABLE job_steps(id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id), item_id INTEGER, workflow_version_id INTEGER REFERENCES workflow_versions(id), no INTEGER NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, stage TEXT NOT NULL, after TEXT NOT NULL DEFAULT '[]',
    operation_id INTEGER REFERENCES operations(id), department_id INTEGER REFERENCES departments(id), machine_id INTEGER REFERENCES machines(id), supplier_id INTEGER REFERENCES parties(id), user_id INTEGER REFERENCES users(id), die_id INTEGER REFERENCES dies(id), checklist_id INTEGER REFERENCES checklists(id),
    once INTEGER NOT NULL DEFAULT 0, unit TEXT NOT NULL DEFAULT 'pcs', plan_in INTEGER NOT NULL DEFAULT 1, plan_out INTEGER NOT NULL DEFAULT 1, plan_min REAL, not_before TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'todo', good INTEGER NOT NULL DEFAULT 0, bad INTEGER NOT NULL DEFAULT 0, worked REAL NOT NULL DEFAULT 0, since INTEGER, rework_of INTEGER REFERENCES job_steps(id));
  -- key: sent with every form, so the same press cannot be counted twice.
  CREATE TABLE step_events(id INTEGER PRIMARY KEY, step_id INTEGER NOT NULL REFERENCES job_steps(id), kind TEXT NOT NULL, good INTEGER NOT NULL DEFAULT 0, bad INTEGER NOT NULL DEFAULT 0, minutes REAL NOT NULL DEFAULT 0, reason TEXT NOT NULL DEFAULT '', machine_id INTEGER REFERENCES machines(id), artwork_id INTEGER REFERENCES artworks(id), key TEXT UNIQUE, date TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL);
  CREATE TABLE inspections(id INTEGER PRIMARY KEY, step_id INTEGER NOT NULL REFERENCES job_steps(id), list TEXT NOT NULL, points TEXT NOT NULL, sample INTEGER NOT NULL, good INTEGER NOT NULL, bad INTEGER NOT NULL, rework INTEGER NOT NULL, why TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL);
  -- till: expected last day, empty when unknown. done_at: working again.
  CREATE TABLE machine_stops(id INTEGER PRIMARY KEY, machine_id INTEGER NOT NULL REFERENCES machines(id), kind TEXT NOT NULL, starts TEXT NOT NULL, till TEXT NOT NULL DEFAULT '', reason TEXT NOT NULL, parts TEXT NOT NULL DEFAULT '', cost INTEGER NOT NULL DEFAULT 0, done_at TEXT, user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL);
  CREATE TABLE days_off(id INTEGER PRIMARY KEY, date TEXT NOT NULL UNIQUE, name TEXT NOT NULL);
  -- route: '' no job card, 'draft' or 'released'. route_for: the items it was made for, to notice later changes. held: why work is stopped.
  ALTER TABLE orders ADD COLUMN route TEXT NOT NULL DEFAULT '';
  ALTER TABLE orders ADD COLUMN route_for TEXT NOT NULL DEFAULT '';
  ALTER TABLE orders ADD COLUMN held TEXT NOT NULL DEFAULT '';
  ALTER TABLE orders ADD COLUMN urgent INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE files ADD COLUMN order_id INTEGER REFERENCES orders(id);
  ALTER TABLE files ADD COLUMN step_id INTEGER REFERENCES job_steps(id);
  ALTER TABLE machines ADD COLUMN hours_day REAL;
  ALTER TABLE departments ADD COLUMN lanes INTEGER;
  CREATE INDEX i_job_steps ON job_steps(order_id);
  CREATE INDEX i_step_events ON step_events(step_id);
  CREATE INDEX i_artworks ON artworks(order_id);
  CREATE INDEX i_inspections ON inspections(step_id);
  CREATE INDEX i_files_order ON files(order_id);
  ${LISTS_6.map(([name, points], i) => `INSERT INTO checklists(id,name,points) VALUES(${i + 1},'${q(name)}','${q(JSON.stringify(points))}');`).join('')}
  ${FLOWS_6.map(([name, fits, spec], i) => `INSERT INTO workflows(id,name,fits) VALUES(${i + 1},'${q(name)}','${fits}');INSERT INTO workflow_versions(workflow_id,no,spec,at) VALUES(${i + 1},1,'${q(JSON.stringify(spec))}','');`).join('')}`,
  // 7: places, reservations, offcuts, purchase orders with parts arriving, supplier invoices, outside work, packing, deliveries, complaints
  `CREATE TABLE places(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, branch_id INTEGER REFERENCES branches(id), notes TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1);
  INSERT INTO places(id,name) VALUES(1,'Main store');
  -- status: draft, open (ordered), closed or cancelled.
  CREATE TABLE purchase_orders(id INTEGER PRIMARY KEY, supplier_id INTEGER NOT NULL REFERENCES parties(id), status TEXT NOT NULL DEFAULT 'draft', date TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL DEFAULT '');
  INSERT INTO purchase_orders(id,supplier_id,status,date,user_id) SELECT id, supplier_id, CASE status WHEN 'open' THEN 'open' WHEN 'received' THEN 'closed' ELSE 'cancelled' END, date, user_id FROM stock_orders;
  -- One delivery from a supplier. What came is in moves.
  CREATE TABLE receipts(id INTEGER PRIMARY KEY, po_id INTEGER NOT NULL REFERENCES purchase_orders(id), doc TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', date TEXT NOT NULL, key TEXT UNIQUE, user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL);
  CREATE TABLE outwork(id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id), step_id INTEGER REFERENCES job_steps(id), supplier_id INTEGER NOT NULL REFERENCES parties(id), what TEXT NOT NULL, qty INTEGER NOT NULL, unit TEXT NOT NULL DEFAULT 'pcs',
    basis TEXT NOT NULL DEFAULT 'job', price INTEGER /* millionths */, due TEXT NOT NULL DEFAULT '', goods TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open', user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL);
  -- kind sent: qty went out. kind back: good, bad and lost came home or never will. Sent = good + bad + lost + still there. void: a mistake, not counted.
  CREATE TABLE outwork_moves(id INTEGER PRIMARY KEY, outwork_id INTEGER NOT NULL REFERENCES outwork(id), kind TEXT NOT NULL, qty INTEGER NOT NULL DEFAULT 0, good INTEGER NOT NULL DEFAULT 0, bad INTEGER NOT NULL DEFAULT 0, lost INTEGER NOT NULL DEFAULT 0, reason TEXT NOT NULL DEFAULT '', doc TEXT NOT NULL DEFAULT '',
    void INTEGER NOT NULL DEFAULT 0, key TEXT UNIQUE, date TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL);
  -- Supplier invoices. For stock the amount owed is in moves.payable and diff says how much this invoice changed it; for outside work the invoice itself is what we owe.
  CREATE TABLE bills(id INTEGER PRIMARY KEY, supplier_id INTEGER NOT NULL REFERENCES parties(id), po_id INTEGER REFERENCES purchase_orders(id), outwork_id INTEGER REFERENCES outwork(id), no TEXT NOT NULL COLLATE NOCASE, date TEXT NOT NULL, amount INTEGER NOT NULL, diff INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', void_at TEXT, user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL);
  CREATE UNIQUE INDEX one_bill ON bills(supplier_id, no) WHERE void_at IS NULL;
  -- Rebuilt so that new kinds of movement are possible. of_move: the purchase that goods sent back came from.
  CREATE TABLE moves_new(id INTEGER PRIMARY KEY, material_id INTEGER NOT NULL REFERENCES materials(id), kind TEXT NOT NULL, qty REAL NOT NULL, value INTEGER NOT NULL, payable INTEGER NOT NULL DEFAULT 0,
    supplier_id INTEGER REFERENCES parties(id), order_id INTEGER REFERENCES orders(id), item_id INTEGER, date TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', user_id INTEGER NOT NULL REFERENCES users(id), reversal_of INTEGER UNIQUE REFERENCES moves(id),
    place_id INTEGER NOT NULL DEFAULT 1 REFERENCES places(id), line_id INTEGER REFERENCES stock_orders(id), receipt_id INTEGER REFERENCES receipts(id), bill_id INTEGER REFERENCES bills(id), of_move INTEGER REFERENCES moves(id));
  INSERT INTO moves_new(id,material_id,kind,qty,value,payable,supplier_id,order_id,item_id,date,note,user_id,reversal_of,line_id) SELECT id,material_id,kind,qty,value,payable,supplier_id,order_id,item_id,date,note,user_id,reversal_of,(SELECT s.id FROM stock_orders s WHERE s.move_id=moves.id) FROM moves;
  DROP TABLE moves; ALTER TABLE moves_new RENAME TO moves;
  -- The lines of a purchase order. price: millionths for one unit. move_id was used before upgrade 7 only.
  CREATE TABLE stock_orders_new(id INTEGER PRIMARY KEY, material_id INTEGER NOT NULL REFERENCES materials(id), supplier_id INTEGER NOT NULL REFERENCES parties(id), order_id INTEGER REFERENCES orders(id), qty REAL NOT NULL, date TEXT NOT NULL, expected TEXT, note TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'draft',
    move_id INTEGER REFERENCES moves(id), user_id INTEGER NOT NULL REFERENCES users(id), po_id INTEGER NOT NULL REFERENCES purchase_orders(id), price INTEGER, received REAL NOT NULL DEFAULT 0, rejected REAL NOT NULL DEFAULT 0);
  INSERT INTO stock_orders_new(id,material_id,supplier_id,order_id,qty,date,expected,note,status,move_id,user_id,po_id,received) SELECT id,material_id,supplier_id,order_id,qty,date,expected,note,status,move_id,user_id,id,CASE status WHEN 'received' THEN qty ELSE 0 END FROM stock_orders;
  DROP TABLE stock_orders; ALTER TABLE stock_orders_new RENAME TO stock_orders;
  CREATE TABLE purchase_requests(id INTEGER PRIMARY KEY, material_id INTEGER NOT NULL REFERENCES materials(id), qty REAL NOT NULL, order_id INTEGER REFERENCES orders(id), note TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open', line_id INTEGER REFERENCES stock_orders(id), user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL);
  CREATE TABLE offers(id INTEGER PRIMARY KEY, material_id INTEGER NOT NULL REFERENCES materials(id), supplier_id INTEGER NOT NULL REFERENCES parties(id), qty REAL NOT NULL DEFAULT 0, price INTEGER NOT NULL, lead_days INTEGER, until TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', date TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id));
  -- Stock kept for a job and not issued yet.
  CREATE TABLE reservations(id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id), material_id INTEGER NOT NULL REFERENCES materials(id), qty REAL NOT NULL CHECK(qty>0), user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL, UNIQUE(order_id, material_id));
  -- Usable leftovers. They have no value: the first job paid for the whole sheet. What is left = qty - what offcut_uses took.
  CREATE TABLE offcuts(id INTEGER PRIMARY KEY, material_id INTEGER NOT NULL REFERENCES materials(id), w REAL NOT NULL, h REAL NOT NULL, qty INTEGER NOT NULL, place_id INTEGER NOT NULL REFERENCES places(id), condition TEXT NOT NULL DEFAULT 'good', note TEXT NOT NULL DEFAULT '', order_id INTEGER REFERENCES orders(id), user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL);
  CREATE TABLE offcut_uses(id INTEGER PRIMARY KEY, offcut_id INTEGER NOT NULL REFERENCES offcuts(id), qty INTEGER NOT NULL, order_id INTEGER REFERENCES orders(id), note TEXT NOT NULL DEFAULT '', user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL);
  CREATE TABLE packs(id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id), item_id INTEGER NOT NULL, qty INTEGER NOT NULL, per_box INTEGER NOT NULL, place TEXT NOT NULL DEFAULT '', user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL);
  -- status: planned, out, delivered or cancelled. place: the address as it was then, as JSON.
  CREATE TABLE deliveries(id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES parties(id), status TEXT NOT NULL DEFAULT 'planned', date TEXT NOT NULL, place TEXT NOT NULL, driver_id INTEGER REFERENCES users(id), vehicle TEXT NOT NULL DEFAULT '', cost INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', blind INTEGER NOT NULL DEFAULT 0,
    left_at TEXT, got_at TEXT, got_name TEXT NOT NULL DEFAULT '', got_note TEXT NOT NULL DEFAULT '', key TEXT UNIQUE, user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL);
  CREATE TABLE delivery_lines(id INTEGER PRIMARY KEY, delivery_id INTEGER NOT NULL REFERENCES deliveries(id), order_id INTEGER NOT NULL REFERENCES orders(id), item_id INTEGER NOT NULL, title TEXT NOT NULL, qty INTEGER NOT NULL, boxes INTEGER NOT NULL DEFAULT 0);
  -- kind: complaint or return. qty: pieces that came back. todo, once closed: resend, remake, credit or none. again: good pieces to send once more.
  CREATE TABLE complaints(id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id), item_id INTEGER NOT NULL, delivery_id INTEGER REFERENCES deliveries(id), kind TEXT NOT NULL, qty INTEGER NOT NULL DEFAULT 0, again INTEGER NOT NULL DEFAULT 0, reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', todo TEXT NOT NULL DEFAULT '', answer TEXT NOT NULL DEFAULT '', user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL, done_by INTEGER REFERENCES users(id), done_at TEXT);
  ALTER TABLE materials ADD COLUMN owner_id INTEGER REFERENCES parties(id);
  ALTER TABLE orders ADD COLUMN pack_note TEXT NOT NULL DEFAULT '';
  ALTER TABLE files ADD COLUMN delivery_id INTEGER REFERENCES deliveries(id);
  ALTER TABLE files ADD COLUMN complaint_id INTEGER REFERENCES complaints(id);
  CREATE INDEX i_moves ON moves(material_id);
  CREATE INDEX i_moves_order ON moves(order_id);
  CREATE INDEX i_lines ON stock_orders(po_id);
  CREATE INDEX i_outwork ON outwork(order_id);
  CREATE INDEX i_outwork_moves ON outwork_moves(outwork_id);
  CREATE INDEX i_delivery_lines ON delivery_lines(order_id);`,
  // 8: accounts and journals, part and joint invoices, credit notes, VAT on purchases, real job cost
  `CREATE TABLE accounts(id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL UNIQUE, type TEXT NOT NULL CHECK(type IN ('asset','liability','equity','income','cost','expense')), key TEXT UNIQUE, money INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1);
  INSERT INTO accounts(code,name,type,key,money) VALUES ${ACCOUNTS_8.map(([code, name, type, key, money = 0]) => `('${code}','${name}','${type}',${key ? `'${key}'` : 'NULL'},${money})`).join(',')};
  -- One entry in the books. src and src_id: the record it comes from; part: '' or what happened to it later, such as void. The unique key makes a second posting impossible.
  CREATE TABLE journals(id INTEGER PRIMARY KEY, date TEXT NOT NULL, src TEXT NOT NULL, src_id INTEGER NOT NULL, part TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', user_id INTEGER REFERENCES users(id), at TEXT NOT NULL, UNIQUE(src, src_id, part));
  -- amount: above zero is debit, below zero is credit. The lines of an entry add up to zero.
  CREATE TABLE journal_lines(id INTEGER PRIMARY KEY, journal_id INTEGER NOT NULL REFERENCES journals(id), account_id INTEGER NOT NULL REFERENCES accounts(id), amount INTEGER NOT NULL, party_id INTEGER REFERENCES parties(id));
  CREATE INDEX i_jlines ON journal_lines(journal_id);
  CREATE INDEX i_jlines_account ON journal_lines(account_id);
  CREATE INDEX i_journals ON journals(date);
  -- What is posted stays. A mistake is corrected by a second entry.
  CREATE TRIGGER journals_keep BEFORE UPDATE ON journals BEGIN SELECT RAISE(ABORT,'posted entries cannot change'); END;
  CREATE TRIGGER journals_stay BEFORE DELETE ON journals BEGIN SELECT RAISE(ABORT,'posted entries cannot change'); END;
  CREATE TRIGGER jlines_keep BEFORE UPDATE ON journal_lines BEGIN SELECT RAISE(ABORT,'posted entries cannot change'); END;
  CREATE TRIGGER jlines_stay BEFORE DELETE ON journal_lines BEGIN SELECT RAISE(ABORT,'posted entries cannot change'); END;
  -- Entries a person writes. lines: [[account id, amount]] as JSON.
  CREATE TABLE manual_entries(id INTEGER PRIMARY KEY, date TEXT NOT NULL, note TEXT NOT NULL, lines TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'manual', status TEXT NOT NULL DEFAULT 'posted', void_date TEXT, key TEXT UNIQUE, user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL);
  CREATE TABLE statements(id INTEGER PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES accounts(id), date TEXT NOT NULL, balance INTEGER NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL);
  CREATE TABLE statement_lines(line_id INTEGER PRIMARY KEY REFERENCES journal_lines(id), statement_id INTEGER NOT NULL REFERENCES statements(id));
  CREATE TABLE vat_rates(id INTEGER PRIMARY KEY, starts TEXT NOT NULL UNIQUE, rate REAL NOT NULL, note TEXT NOT NULL DEFAULT '', user_id INTEGER REFERENCES users(id));
  CREATE TABLE assets(id INTEGER PRIMARY KEY, name TEXT NOT NULL, machine_id INTEGER REFERENCES machines(id), date TEXT NOT NULL, cost INTEGER NOT NULL, vat INTEGER NOT NULL DEFAULT 0, used INTEGER NOT NULL DEFAULT 0, rest INTEGER NOT NULL DEFAULT 0, months INTEGER NOT NULL, starts TEXT NOT NULL, money_id INTEGER REFERENCES accounts(id), gone TEXT, gone_for INTEGER NOT NULL DEFAULT 0, gone_vat INTEGER NOT NULL DEFAULT 0, gone_money INTEGER REFERENCES accounts(id), user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL);
  DROP INDEX one_active_invoice;
  ALTER TABLE invoices ADD COLUMN key TEXT;
  CREATE UNIQUE INDEX i_invoice_key ON invoices(key);
  -- The jobs of an invoice. sub - discount = net: the part of the agreed price it bills. extra: charges on top of that price. invoices.order_id is the first of them.
  CREATE TABLE invoice_jobs(invoice_id INTEGER NOT NULL REFERENCES invoices(id), order_id INTEGER NOT NULL REFERENCES orders(id), sub INTEGER NOT NULL, discount INTEGER NOT NULL, net INTEGER NOT NULL, extra INTEGER NOT NULL DEFAULT 0, vat INTEGER NOT NULL, total INTEGER NOT NULL, PRIMARY KEY(invoice_id, order_id));
  INSERT INTO invoice_jobs SELECT id, order_id, json_extract(snapshot,'$.t.sub'), json_extract(snapshot,'$.t.discount'), net, 0, vat, total FROM invoices;
  -- item_id has no link so that history survives deleting the item. qty: pieces billed, 0 when a share of the price was billed.
  CREATE TABLE invoice_lines(id INTEGER PRIMARY KEY, invoice_id INTEGER NOT NULL REFERENCES invoices(id), order_id INTEGER NOT NULL REFERENCES orders(id), item_id INTEGER, qty INTEGER NOT NULL DEFAULT 0, price INTEGER NOT NULL);
  INSERT INTO invoice_lines(invoice_id,order_id,item_id,qty,price) SELECT v.id, v.order_id, i.id, i.qty, i.price FROM invoices v JOIN items i ON i.order_id=v.order_id WHERE v.void_date IS NULL;
  CREATE INDEX i_invoice_jobs ON invoice_jobs(order_id);
  CREATE INDEX i_invoice_lines ON invoice_lines(order_id);
  CREATE INDEX i_invoices ON invoices(customer_id);
  -- Part credits. Cancelling a whole invoice stays on the invoice itself (void_date). jobs: how much of net belongs to each job, as JSON.
  CREATE TABLE credit_notes(id INTEGER PRIMARY KEY, invoice_id INTEGER NOT NULL REFERENCES invoices(id), no INTEGER NOT NULL, customer_id INTEGER NOT NULL REFERENCES parties(id), date TEXT NOT NULL, net INTEGER NOT NULL, vat INTEGER NOT NULL, total INTEGER NOT NULL, commission INTEGER NOT NULL DEFAULT 0, code TEXT NOT NULL, reason TEXT NOT NULL, snapshot TEXT NOT NULL, jobs TEXT NOT NULL, uuid TEXT NOT NULL, sent TEXT, key TEXT UNIQUE, user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL, UNIQUE(invoice_id, no));
  ALTER TABLE payments ADD COLUMN invoice_id INTEGER REFERENCES invoices(id);
  ALTER TABLE payments ADD COLUMN money_id INTEGER REFERENCES accounts(id);
  ALTER TABLE payments ADD COLUMN void_date TEXT;
  ALTER TABLE payments ADD COLUMN key TEXT;
  CREATE UNIQUE INDEX i_payment_key ON payments(key);
  UPDATE payments SET money_id=(SELECT id FROM accounts WHERE key=CASE payments.method WHEN 'Cash' THEN 'cash' ELSE 'bank' END), void_date=CASE voided WHEN 1 THEN date END;
  -- amount: what was paid, with VAT. vat: the part of it that is VAT.
  ALTER TABLE expenses ADD COLUMN vat INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE expenses ADD COLUMN account_id INTEGER REFERENCES accounts(id);
  ALTER TABLE expenses ADD COLUMN money_id INTEGER REFERENCES accounts(id);
  ALTER TABLE expenses ADD COLUMN order_id INTEGER REFERENCES orders(id);
  ALTER TABLE expenses ADD COLUMN void_date TEXT;
  ALTER TABLE expenses ADD COLUMN key TEXT;
  CREATE UNIQUE INDEX i_expense_key ON expenses(key);
  CREATE INDEX i_expenses_job ON expenses(order_id);
  UPDATE expenses SET account_id=COALESCE((SELECT id FROM accounts WHERE name=expenses.category AND type='expense'),(SELECT id FROM accounts WHERE key='other')), money_id=(SELECT id FROM accounts WHERE key=CASE expenses.method WHEN 'Cash' THEN 'cash' ELSE 'bank' END), void_date=CASE voided WHEN 1 THEN date END;
  -- VAT on top of bills.amount and moves.payable. It is owed to the supplier and is not a cost.
  ALTER TABLE bills ADD COLUMN vat INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE moves ADD COLUMN vat INTEGER NOT NULL DEFAULT 0;
  -- Cost of the minutes of an event at the rates of that day; empty when there was no rate.
  ALTER TABLE step_events ADD COLUMN machine_cost INTEGER;
  ALTER TABLE step_events ADD COLUMN wage_cost INTEGER;
  ALTER TABLE departments ADD COLUMN hour_rate INTEGER;
  -- The final result of a job. data: the figures as they were, as JSON. A job opened again and closed again has several rows.
  CREATE TABLE job_results(id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id), data TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', open INTEGER NOT NULL DEFAULT 0, user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL);`,
  // Version 9: staff, attendance, commission and payroll.
  `UPDATE accounts SET name=name || ' (2)' WHERE name IN ('Salaries to pay','Advances to staff','Commission','End of service') AND key IS NULL;
  UPDATE accounts SET key='salaries' WHERE name='Salaries' AND key IS NULL;
  INSERT INTO accounts(code,name,type,key) SELECT (WITH RECURSIVE c(x) AS (SELECT 1410 UNION ALL SELECT x+1 FROM c WHERE EXISTS(SELECT 1 FROM accounts WHERE code=CAST(x AS TEXT))) SELECT CAST(MAX(x) AS TEXT) FROM c), 'Advances to staff', 'asset', 'advances';
  INSERT INTO accounts(code,name,type,key) SELECT (WITH RECURSIVE c(x) AS (SELECT 2050 UNION ALL SELECT x+1 FROM c WHERE EXISTS(SELECT 1 FROM accounts WHERE code=CAST(x AS TEXT))) SELECT CAST(MAX(x) AS TEXT) FROM c), 'Salaries to pay', 'liability', 'wages_due';
  INSERT INTO accounts(code,name,type,key) SELECT (WITH RECURSIVE c(x) AS (SELECT 6015 UNION ALL SELECT x+1 FROM c WHERE EXISTS(SELECT 1 FROM accounts WHERE code=CAST(x AS TEXT))) SELECT CAST(MAX(x) AS TEXT) FROM c), 'Commission', 'expense', 'commission';
  INSERT INTO accounts(code,name,type,key) SELECT (WITH RECURSIVE c(x) AS (SELECT 6016 UNION ALL SELECT x+1 FROM c WHERE EXISTS(SELECT 1 FROM accounts WHERE code=CAST(x AS TEXT))) SELECT CAST(MAX(x) AS TEXT) FROM c), 'End of service', 'expense', 'eos';
  -- days: working days, 0 is Sunday. A shift that ends before it starts runs over midnight.
  CREATE TABLE shifts(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, starts TEXT NOT NULL, ends TEXT NOT NULL, break_min INTEGER NOT NULL DEFAULT 0, days TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
  -- leave_from: leave is earned and counted from this day. What was left before is a row in leave_adjust.
  CREATE TABLE employees(id INTEGER PRIMARY KEY, name TEXT NOT NULL, job TEXT NOT NULL DEFAULT '', user_id INTEGER UNIQUE REFERENCES users(id), department_id INTEGER REFERENCES departments(id), branch_id INTEGER REFERENCES branches(id), shift_id INTEGER REFERENCES shifts(id),
    joined TEXT NOT NULL, leave_from TEXT NOT NULL, probation TEXT NOT NULL DEFAULT '', left_on TEXT NOT NULL DEFAULT '', left_why TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', nationality TEXT NOT NULL DEFAULT '', sos_name TEXT NOT NULL DEFAULT '', sos_phone TEXT NOT NULL DEFAULT '',
    person_no TEXT NOT NULL DEFAULT '', bank TEXT NOT NULL DEFAULT '', iban TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', at TEXT NOT NULL);
  -- Monthly pay from a date on. A change is a new row.
  CREATE TABLE pay_rates(id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES employees(id), starts TEXT NOT NULL, basic INTEGER NOT NULL, housing INTEGER NOT NULL DEFAULT 0, transport INTEGER NOT NULL DEFAULT 0, other INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL, UNIQUE(employee_id, starts));
  CREATE TABLE employee_docs(id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES employees(id), kind TEXT NOT NULL, number TEXT NOT NULL DEFAULT '', issued TEXT NOT NULL DEFAULT '', expires TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1, user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL);
  ALTER TABLE files ADD COLUMN doc_id INTEGER REFERENCES employee_docs(id);
  -- Overtime, absence and end-of-service rules from a date on, as JSON. Empty until the press enters its own.
  CREATE TABLE hr_rules(id INTEGER PRIMARY KEY, starts TEXT NOT NULL UNIQUE, data TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL);
  -- days_year: earned per year of service, 0 when nothing is earned. tiers: [[days, paid %], ...] per calendar year; days after the last tier are unpaid.
  CREATE TABLE leave_types(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, days_year REAL NOT NULL DEFAULT 0, tiers TEXT NOT NULL, counts TEXT NOT NULL CHECK(counts IN ('calendar','working')), active INTEGER NOT NULL DEFAULT 1);
  CREATE TABLE leave_adjust(id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES employees(id), type_id INTEGER NOT NULL REFERENCES leave_types(id), days REAL NOT NULL, date TEXT NOT NULL, note TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL);
  CREATE TABLE attendance(id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES employees(id), date TEXT NOT NULL, time_in TEXT NOT NULL DEFAULT '', time_out TEXT NOT NULL DEFAULT '', absent INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', source TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL, UNIQUE(employee_id, date));
  -- kind: leave, overtime or fix (a forgotten or wrong time). run_id: the payroll that paid the overtime.
  CREATE TABLE payruns(id INTEGER PRIMARY KEY, month TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('waiting','final','refused','void')), note TEXT NOT NULL DEFAULT '', totals TEXT NOT NULL, net INTEGER NOT NULL, posted TEXT, void_date TEXT, void_why TEXT NOT NULL DEFAULT '', key TEXT UNIQUE, user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL);
  CREATE TABLE requests(id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES employees(id), kind TEXT NOT NULL CHECK(kind IN ('leave','overtime','fix')), type_id INTEGER REFERENCES leave_types(id), starts TEXT NOT NULL, ends TEXT NOT NULL, hours REAL, rate TEXT, time_in TEXT, time_out TEXT, reason TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open', answer TEXT NOT NULL DEFAULT '', decided_by INTEGER REFERENCES users(id), decided_at TEXT, run_id INTEGER REFERENCES payruns(id), user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL);
  CREATE INDEX i_requests ON requests(employee_id);
  CREATE TABLE wage_pays(id INTEGER PRIMARY KEY, run_id INTEGER NOT NULL REFERENCES payruns(id), date TEXT NOT NULL, money_id INTEGER NOT NULL REFERENCES accounts(id), amount INTEGER NOT NULL, void_date TEXT, key TEXT UNIQUE, user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL);
  -- data: the payslip as it was, as JSON.
  CREATE TABLE paylines(id INTEGER PRIMARY KEY, run_id INTEGER NOT NULL REFERENCES payruns(id), employee_id INTEGER NOT NULL REFERENCES employees(id), month TEXT NOT NULL, salary INTEGER NOT NULL, net INTEGER NOT NULL, data TEXT NOT NULL, pay_id INTEGER REFERENCES wage_pays(id), UNIQUE(run_id, employee_id));
  CREATE INDEX i_paylines ON paylines(employee_id, month);
  CREATE TABLE pay_items(id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES employees(id), month TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('bonus','deduction','gratuity','leave')), amount INTEGER NOT NULL, note TEXT NOT NULL, run_id INTEGER REFERENCES payruns(id), key TEXT UNIQUE, user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL);
  CREATE TABLE advances(id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES employees(id), date TEXT NOT NULL, amount INTEGER NOT NULL, per_month INTEGER NOT NULL, money_id INTEGER NOT NULL REFERENCES accounts(id), note TEXT NOT NULL DEFAULT '', void_date TEXT, key TEXT UNIQUE, user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL);
  CREATE TABLE advance_backs(id INTEGER PRIMARY KEY, advance_id INTEGER NOT NULL REFERENCES advances(id), run_id INTEGER NOT NULL REFERENCES payruns(id), amount INTEGER NOT NULL);
  -- user_id empty: for every salesman without a rule of their own. An invoice keeps the rule of its own date. tiers: [[from, %], ...] of the month.
  CREATE TABLE commission_rules(id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id), starts TEXT NOT NULL, basis TEXT NOT NULL CHECK(basis IN ('invoiced','collected','profit')), rate REAL NOT NULL, tiers TEXT NOT NULL DEFAULT '[]', whole INTEGER NOT NULL DEFAULT 0, min_margin REAL, cap INTEGER, bonus INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', made_by INTEGER REFERENCES users(id), at TEXT NOT NULL);
  CREATE TABLE targets(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), starts TEXT NOT NULL, month INTEGER NOT NULL DEFAULT 0, quarter INTEGER NOT NULL DEFAULT 0, year INTEGER NOT NULL DEFAULT 0, UNIQUE(user_id, starts));
  -- Exceptions of one job: a second salesman with a share, no commission at all, or commission although the profit is low.
  CREATE TABLE order_commission(id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id), second_id INTEGER REFERENCES users(id), second_share REAL NOT NULL DEFAULT 0, none INTEGER NOT NULL DEFAULT 0, allow INTEGER NOT NULL DEFAULT 0, reason TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL);
  CREATE TABLE commission_statements(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), month TEXT NOT NULL, amount INTEGER NOT NULL, data TEXT NOT NULL, void INTEGER NOT NULL DEFAULT 0, run_id INTEGER REFERENCES payruns(id), made_by INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL);
  CREATE UNIQUE INDEX i_statement ON commission_statements(user_id, month) WHERE void=0;
  -- What each statement counted. The next one counts only what came after, so nothing is paid twice.
  CREATE TABLE commission_lines(id INTEGER PRIMARY KEY, statement_id INTEGER NOT NULL REFERENCES commission_statements(id), user_id INTEGER NOT NULL REFERENCES users(id), invoice_id INTEGER NOT NULL REFERENCES invoices(id), order_id INTEGER NOT NULL REFERENCES orders(id), base INTEGER NOT NULL, amount INTEGER NOT NULL);
  CREATE INDEX i_commission_lines ON commission_lines(user_id, invoice_id);
  -- The percentages and targets used so far go on as rules from this month. Older invoices keep the commission written on them.
  INSERT INTO commission_rules(user_id, starts, basis, rate, note, at) SELECT id, strftime('%Y-%m-01','now'), 'invoiced', commission, 'Taken over from the user list', strftime('%Y-%m-%d %H:%M','now') FROM users WHERE role='sales' AND commission>0;
  INSERT INTO targets(user_id, starts, month) SELECT id, strftime('%Y-%m-01','now'), target FROM users WHERE role='sales' AND target>0;`,
  // 9 -> 10: what customers do in their own login, alerts, messages to customers, keys for other programs, saved reports.
  `ALTER TABLE users ADD COLUMN email TEXT NOT NULL DEFAULT '';
  ALTER TABLE users ADD COLUMN lang TEXT NOT NULL DEFAULT 'en';
  -- Only for customer logins: may this person see quotations, invoices and the statement? Off for every login that already exists.
  ALTER TABLE users ADD COLUMN money INTEGER NOT NULL DEFAULT 0;
  -- Kinds of alerts this person does not want, and kinds they also want by email, separated by spaces.
  ALTER TABLE users ADD COLUMN mutes TEXT NOT NULL DEFAULT '';
  ALTER TABLE users ADD COLUMN mails TEXT NOT NULL DEFAULT '';
  -- The customer agreed to get automatic messages this way.
  ALTER TABLE parties ADD COLUMN msg_email INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE parties ADD COLUMN msg_whatsapp INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE parties ADD COLUMN lang TEXT NOT NULL DEFAULT 'en';
  ALTER TABLE quotations ADD COLUMN refused_how TEXT NOT NULL DEFAULT '';
  ALTER TABLE leads ADD COLUMN order_id INTEGER REFERENCES orders(id); -- the job the customer wants again
  ALTER TABLE leads ADD COLUMN at TEXT;
  ALTER TABLE leads ADD COLUMN key TEXT;
  CREATE UNIQUE INDEX i_lead_key ON leads(key);
  CREATE INDEX i_leads_customer ON leads(customer_id);
  ALTER TABLE files ADD COLUMN lead_id INTEGER REFERENCES leads(id);
  ALTER TABLE complaints ADD COLUMN key TEXT;
  CREATE UNIQUE INDEX i_complaint_key ON complaints(key);
  CREATE TABLE messages(id INTEGER PRIMARY KEY, party_id INTEGER NOT NULL REFERENCES parties(id), from_customer INTEGER NOT NULL, text TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL, seen_at TEXT, key TEXT UNIQUE);
  CREATE INDEX i_messages ON messages(party_id);
  -- state: 1 when the alert follows from how things are now. Once that is no longer so, "over" is set, and the same thing can be reported again later.
  CREATE TABLE notices(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), kind TEXT NOT NULL, key TEXT NOT NULL, info TEXT NOT NULL, link TEXT NOT NULL, state INTEGER NOT NULL, over INTEGER NOT NULL DEFAULT 0, at TEXT NOT NULL, seen_at TEXT);
  CREATE UNIQUE INDEX i_notice_open ON notices(user_id, key) WHERE over=0;
  CREATE INDEX i_notice_new ON notices(user_id) WHERE seen_at IS NULL AND over=0;
  -- Everything sent, or waiting to be sent, outside the system. next_at is in milliseconds.
  CREATE TABLE outbox(id INTEGER PRIMARY KEY, channel TEXT NOT NULL CHECK(channel IN ('email','whatsapp')), kind TEXT NOT NULL, ref INTEGER, party_id INTEGER REFERENCES parties(id), user_id INTEGER REFERENCES users(id), addr TEXT NOT NULL, subject TEXT NOT NULL DEFAULT '', body TEXT NOT NULL, template TEXT NOT NULL DEFAULT '', auto INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','sending','sent','failed','unsure','cancelled','byhand')), tries INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL DEFAULT 0, error TEXT NOT NULL DEFAULT '', remote_id TEXT NOT NULL DEFAULT '', key TEXT UNIQUE, by_id INTEGER REFERENCES users(id), at TEXT NOT NULL, done_at TEXT);
  CREATE INDEX i_outbox ON outbox(status, next_at);
  CREATE INDEX i_outbox_party ON outbox(party_id);
  CREATE TABLE api_keys(id INTEGER PRIMARY KEY, name TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, areas TEXT NOT NULL, branch_id INTEGER REFERENCES branches(id), active INTEGER NOT NULL DEFAULT 1, used_at TEXT, user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL);
  CREATE TABLE views(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), name TEXT NOT NULL, url TEXT NOT NULL);
  CREATE INDEX i_views ON views(user_id);
  CREATE INDEX i_order_dates ON orders(date);
  CREATE INDEX i_step_dates ON step_events(date);
  CREATE INDEX i_move_dates ON moves(date);
  CREATE INDEX i_deliveries ON deliveries(customer_id, status);
  CREATE INDEX i_lines_delivery ON delivery_lines(delivery_id);
  CREATE INDEX i_designs_order ON order_designs(design_id);
  CREATE INDEX i_credit_invoice ON credit_notes(invoice_id);
  CREATE INDEX i_credit_customer ON credit_notes(customer_id);
  CREATE INDEX i_journal_src ON journals(src, src_id);
  CREATE INDEX i_complaints ON complaints(order_id);
  CREATE INDEX i_party_kind ON parties(kind, name);`,
];
