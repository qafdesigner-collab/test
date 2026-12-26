/* Additive upgrades. Entry i takes the database from version i+2 to i+3; version 2 is SCHEMA in db.js.
   Never edit an entry that has been released: add a new one. db.js saves a copy of the database first. */
const OPERATIONS = ['Artwork and prepress', 'Plate making', 'Offset printing', 'Digital printing', 'UV printing', 'Flex printing', 'Lamination', 'Foiling', 'Spot UV', 'Embossing', 'Die making', 'Die cutting', 'Creasing', 'Cutting', 'Folding', 'Pasting', 'Handle fixing', 'Cup forming', 'Gathering', 'Binding', 'Trimming', 'Inspection', 'Packing', 'Delivery'];
const DEPARTMENTS = ['Design', 'Printing', 'Finishing', 'Stores', 'Sales', 'Accounts', 'Delivery'];
const seed = (table, names) => `INSERT INTO ${table}(name) VALUES ${names.map(x => `('${x}')`).join(',')};`;
export const SEEDED = [...OPERATIONS, ...DEPARTMENTS, 'Main branch'];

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
];
