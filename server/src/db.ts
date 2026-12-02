import Database from 'better-sqlite3';
import { dbFile } from './paths.js';
import { hashPin } from './pins.js';

const db = new Database(dbFile());
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

interface Migration {
  id: number;
  name: string;
  run: (db: Database.Database) => void;
}

const migrations: Migration[] = [
  {
    id: 1,
    name: 'initial schema',
    run: (d) => {
      d.exec(`
        CREATE TABLE customers (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT,
          phone TEXT NOT NULL,
          car_number TEXT NOT NULL,
          bay TEXT,
          whatsapp_opt_in INTEGER NOT NULL DEFAULT 1,
          notes TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX idx_customers_phone ON customers(phone);
        CREATE INDEX idx_customers_car ON customers(car_number);

        CREATE TABLE services (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          description TEXT,
          active INTEGER NOT NULL DEFAULT 1,
          sort INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE jobs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
          service_id INTEGER NOT NULL REFERENCES services(id),
          worker TEXT,
          photo_path TEXT,
          status TEXT NOT NULL DEFAULT 'completed',
          message_id INTEGER,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE messages (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          job_id INTEGER REFERENCES jobs(id) ON DELETE SET NULL,
          customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
          phone TEXT NOT NULL,
          to_name TEXT,
          body TEXT NOT NULL,
          template TEXT NOT NULL,
          params TEXT NOT NULL DEFAULT '[]',
          mode TEXT NOT NULL DEFAULT 'simulator',
          direction TEXT NOT NULL DEFAULT 'out',
          state TEXT NOT NULL DEFAULT 'sent',
          error TEXT,
          wamid TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX idx_messages_job ON messages(job_id);
        CREATE INDEX idx_messages_phone ON messages(phone);

        CREATE TABLE settings (
          key TEXT PRIMARY KEY,
          value TEXT
        );

        CREATE TABLE workers (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          phone TEXT
        );
      `);
    },
  },
  {
    id: 2,
    name: 'seed services',
    run: (d) => {
      const count = d.prepare('SELECT COUNT(*) AS c FROM services').get() as { c: number };
      if (count.c > 0) return;
      const rows = [
        ['Exterior Wash & Dry', 'Foam wash, rinse, hand dry'],
        ['Interior Vacuum & Wipe', 'Cabin vacuum, dashboard and trims wiped'],
        ['Full Interior Detailing', 'Deep interior clean, seats and carpets'],
        ['Full Exterior Detailing', 'Wash, clay bar, polish and sealant'],
        ['Ceramic Coating', 'Ceramic coating applied and cured'],
        ['Paint Correction', 'Machine polishing to remove swirls'],
        ['Headlight Restoration', 'Headlight clarity restored'],
        ['Engine Bay Cleaning', 'Degrease and dress engine bay'],
      ];
      const insert = d.prepare('INSERT INTO services (name, description, sort) VALUES (?, ?, ?)');
      rows.forEach((r, i) => insert.run(r[0], r[1], i + 1));
    },
  },
  {
    id: 3,
    name: 'seed demo data',
    run: (d) => {
      if (process.env.SEED_DEMO === '0') return;
      const count = d.prepare('SELECT COUNT(*) AS c FROM customers').get() as { c: number };
      if (count.c > 0) return;
      const customers = [
        ['Arjun Mehta', '+919876500001', 'KA01AB1234', 'Bay 1'],
        ['Neha Sharma', '+919876500002', 'KA02CD5678', 'Bay 2'],
        ['Rahul Verma', '+919876500003', 'KA03EF9012', 'Bay 3'],
        ['Priya Nair', '+919876500004', 'KA04GH3456', 'Bay 4'],
        ['Karthik Iyer', '+919876500005', 'KA05IJ7890', 'Bay 5'],
        ['Sneha Patel', '+919876500006', 'KA01KL2345', 'Bay 6'],
        ['Mohammed Farhan', '+919876500007', 'KA02MN6789', 'Bay 7'],
        ['Divya Rao', '+919876500008', 'KA03OP1122', 'Bay 8'],
      ];
      const insert = d.prepare('INSERT INTO customers (name, phone, car_number, bay) VALUES (?, ?, ?, ?)');
      for (const c of customers) insert.run(c[0], c[1], c[2], c[3]);
    },
  },
  {
    id: 4,
    name: 'jobs.message_id for databases created before it existed',
    run: (d) => {
      const columns = d.prepare(`SELECT name FROM pragma_table_info('jobs')`).all() as { name: string }[];
      if (!columns.some((column) => column.name === 'message_id')) {
        d.exec('ALTER TABLE jobs ADD COLUMN message_id INTEGER');
      }
    },
  },
  {
    id: 5,
    name: 'studio accounts and sign-in sessions',
    run: (d) => {
      d.exec(`
        CREATE TABLE users (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'worker',
          pin_hash TEXT NOT NULL,
          active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE auth_sessions (
          token TEXT PRIMARY KEY,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          expires_at TEXT NOT NULL
        );
        CREATE INDEX idx_auth_sessions_user ON auth_sessions(user_id);
      `);
    },
  },
  {
    id: 6,
    name: 'seed first accounts',
    run: (d) => {
      const count = d.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number };
      if (count.c > 0) return;
      const insert = d.prepare('INSERT INTO users (name, role, pin_hash) VALUES (?, ?, ?)');
      // The owner account always exists — someone has to get in the first time.
      insert.run('Owner', 'admin', hashPin(process.env.SEED_ADMIN_PIN ?? '1234'));
      if (process.env.SEED_DEMO === '0') return;
      insert.run('Ravi', 'worker', hashPin('1111'));
      insert.run('Suresh', 'worker', hashPin('2222'));
    },
  },
  {
    id: 7,
    name: 'sign in with a phone number',
    run: (d) => {
      const columns = d.prepare(`SELECT name FROM pragma_table_info('users')`).all() as { name: string }[];
      if (!columns.some((column) => column.name === 'phone')) {
        d.exec('ALTER TABLE users ADD COLUMN phone TEXT');
      }
      d.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_phone ON users(phone)');
      // Accounts that existed before sign-in became a phone number keep working:
      // the seeded studio numbers go on by name. Anyone else is given a number by
      // the owner in Settings → Team before they can sign in again.
      const seeded: [string, string][] = [
        ['Owner', '9876510001'],
        ['Ravi', '9876510002'],
        ['Suresh', '9876510003'],
      ];
      const assign = d.prepare('UPDATE users SET phone = ? WHERE name = ? AND phone IS NULL');
      for (const [name, phone] of seeded) assign.run(phone, name);
    },
  },
  {
    id: 8,
    name: 'bay flow: service codes, packages, custom labels, floor services and starter cars',
    run: (d) => {
      const addColumn = (table: string, column: string, ddl: string) => {
        const cols = d.prepare(`SELECT name FROM pragma_table_info('${table}')`).all() as { name: string }[];
        if (!cols.some((c) => c.name === column)) d.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
      };
      addColumn('services', 'code', 'code TEXT');
      addColumn('customers', 'package_name', 'package_name TEXT');
      addColumn('customers', 'package_cleans', 'package_cleans INTEGER');
      addColumn('jobs', 'custom_label', 'custom_label TEXT');

      // The floor's four tiles: three counted packages plus a typed "Custom".
      const tiles: [string, string, number, string | null][] = [
        ['Waterless Wash', 'Waterless spray-and-wipe clean', 1, 'waterless'],
        ['Triple Foam Wash', 'Triple foam wash and rinse', 2, 'foam'],
        ['Interior Cleaning', 'Cabin vacuum, wipe and dress', 3, 'interior'],
        ['Custom', 'Anything else — the worker types what it was', 4, null],
      ];
      const findService = d.prepare('SELECT id FROM services WHERE name = ?');
      const insertService = d.prepare('INSERT INTO services (name, description, active, sort, code) VALUES (?, ?, 1, ?, ?)');
      for (const [name, description, sort, code] of tiles) {
        if (!findService.get(name)) insertService.run(name, description, sort, code);
      }
      d.prepare(
        `UPDATE services SET code = CASE name
          WHEN 'Waterless Wash' THEN 'waterless'
          WHEN 'Triple Foam Wash' THEN 'foam'
          WHEN 'Interior Cleaning' THEN 'interior'
          ELSE code END`,
      ).run();
      // The four floor tiles are the only active services; anything else
      // waits switched off in Settings, still readable by the owner.
      d.prepare(
        `UPDATE services SET active = CASE WHEN name IN ('Waterless Wash','Triple Foam Wash','Interior Cleaning','Custom') THEN 1 ELSE 0 END`,
      ).run();

      // Starter cars so the bay -> plate flow has data on day one. The owner
      // replaces these with the real list (same format, see the export sheet)
      // once they have it — this only fills an empty customer book.
      const customers = d.prepare('SELECT COUNT(*) AS c FROM customers').get() as { c: number };
      if (customers.c > 0) return;
      const cars: [string, string, string | null, string, string | null, number | null][] = [
        // bay, car number, owner name, phone, package name, cleans per cycle
        ['Bay 1', 'KA01AB1001', 'Ramesh Kumar', '+919800000001', 'Monthly 12', 12],
        ['Bay 1', 'KA02CD2002', 'Suresh Singh', '+919800000002', 'Monthly 16', 16],
        ['Bay 2', 'KA03EF3003', 'Amit Gupta', '+919800000003', null, null],
        ['Bay 2', 'KA04GH4004', 'Vijay Rao', '+919800000004', 'Monthly 8', 8],
        ['Bay 2', 'KA05IJ5005', null, '+919800000005', null, null],
        ['Bay 3', 'KA06KL6006', 'Deepak Patel', '+919800000006', 'Monthly 12', 12],
        ['Bay 3', 'KA07MN7007', null, '+919800000007', null, null],
        ['Bay 4', 'KA08OP8008', 'Rakesh Yadav', '+919800000008', 'Monthly 16', 16],
        ['Bay 4', 'KA09QR9009', 'Naresh Joshi', '+919800000009', 'Monthly 12', 12],
        ['Bay 4', 'KA10ST1010', null, '+919800000010', null, null],
      ];
      const insertCustomer = d.prepare(
        `INSERT INTO customers (name, phone, car_number, bay, whatsapp_opt_in, notes, package_name, package_cleans)
         VALUES (?, ?, ?, ?, 1, 'Sample database slot — replace with the real car list', ?, ?)`,
      );
      for (const c of cars) insertCustomer.run(c[2], c[3], c[1], c[0], c[4], c[5]);
    },
  },
  {
    id: 9,
    name: 'packages 1-4, sheet uploads and batched service jobs',
    run: (d) => {
      d.exec(`
        CREATE TABLE packages (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          sort INTEGER NOT NULL UNIQUE,
          label TEXT NOT NULL,
          name TEXT NOT NULL,
          description TEXT,
          waterless_limit INTEGER NOT NULL DEFAULT 0,
          interior_limit INTEGER NOT NULL DEFAULT 0,
          foam_limit INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE service_lists (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          service_type TEXT NOT NULL,
          path TEXT NOT NULL,
          uploaded_by TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `);
      const cols = d.prepare(`SELECT name FROM pragma_table_info('customers')`).all() as { name: string }[];
      if (!cols.some((c) => c.name === 'package_id')) {
        d.exec('ALTER TABLE customers ADD COLUMN package_id INTEGER');
      }
      const jobCols = d.prepare(`SELECT name FROM pragma_table_info('jobs')`).all() as { name: string }[];
      if (!jobCols.some((c) => c.name === 'batch_id')) {
        d.exec('ALTER TABLE jobs ADD COLUMN batch_id TEXT');
      }
      // The four packages from the treatments card. Limits are per service per
      // month; the owner picks one of these by number on each customer.
      const count = d.prepare('SELECT COUNT(*) AS c FROM packages').get() as { c: number };
      if (count.c === 0) {
        const insert = d.prepare(
          `INSERT INTO packages (sort, label, name, description, waterless_limit, interior_limit, foam_limit)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        );
        insert.run(1, 'Package 1', 'Premium Monthly', 'Daily waterless wash & wax incl. glass and tyre polish — 30 waterless washes per month', 30, 0, 0);
        insert.run(2, 'Package 2', 'Combo Super Saver', '30 waterless washes + wax, plus 4 interior cleanings a month', 30, 4, 0);
        insert.run(3, 'Package 3', 'Combo Bestselling', '26 waterless washes + wax, 4 interior cleanings and 4 triple foam washes a month', 26, 4, 4);
        insert.run(4, "Package 4 — King's / Queen's", "King's / Queen's", '26 waterless washes, 30 daily interior cleanings, 4 foam washes and weekly waxing', 26, 30, 4);
      }
    },
  },
  {
    id: 10,
    name: 'catch-up: older studio books that skipped the bay-flow columns',
    run: (d) => {
      // Some databases were built by a variant app whose migration #8 was a
      // different change, so the log says "applied" while the columns the bay
      // flow needs were never added. Everything below is guarded and safe to
      // run on any book — it only fills what is genuinely missing.
      const hasColumn = (table: string, column: string) =>
        (d.prepare(`SELECT name FROM pragma_table_info('${table}')`).all() as { name: string }[]).some(
          (c) => c.name === column,
        );
      if (!hasColumn('services', 'code')) d.exec(`ALTER TABLE services ADD COLUMN code TEXT`);
      if (!hasColumn('customers', 'package_name')) d.exec(`ALTER TABLE customers ADD COLUMN package_name TEXT`);
      if (!hasColumn('customers', 'package_cleans')) d.exec(`ALTER TABLE customers ADD COLUMN package_cleans INTEGER`);
      if (!hasColumn('jobs', 'custom_label')) d.exec(`ALTER TABLE jobs ADD COLUMN custom_label TEXT`);

      // The floor's four tiles, exactly as migration 8 seeds them.
      const tiles: [string, string, number, string | null][] = [
        ['Waterless Wash', 'Waterless spray-and-wipe clean', 1, 'waterless'],
        ['Triple Foam Wash', 'Triple foam wash and rinse', 2, 'foam'],
        ['Interior Cleaning', 'Cabin vacuum, wipe and dress', 3, 'interior'],
        ['Custom', 'Anything else — the worker types what it was', 4, null],
      ];
      const findService = d.prepare('SELECT id FROM services WHERE name = ?');
      const insertService = d.prepare('INSERT INTO services (name, description, active, sort, code) VALUES (?, ?, 1, ?, ?)');
      for (const [name, description, sort, code] of tiles) {
        if (!findService.get(name)) insertService.run(name, description, sort, code);
      }
      d.prepare(
        `UPDATE services SET code = CASE name
          WHEN 'Waterless Wash' THEN 'waterless'
          WHEN 'Triple Foam Wash' THEN 'foam'
          WHEN 'Interior Cleaning' THEN 'interior'
          ELSE code END`,
      ).run();
      d.prepare(
        `UPDATE services SET active = CASE WHEN name IN ('Waterless Wash','Triple Foam Wash','Interior Cleaning','Custom') THEN 1 ELSE 0 END`,
      ).run();
    },
  },
  {
    id: 11,
    name: 'sign in with a username',
    run: (d) => {
      const columns = d.prepare(`SELECT name FROM pragma_table_info('users')`).all() as { name: string }[];
      if (!columns.some((column) => column.name === 'username')) {
        d.exec('ALTER TABLE users ADD COLUMN username TEXT');
      }
      // Usernames are unique when set; accounts can still sign in by phone.
      d.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users(username) WHERE username IS NOT NULL');
    },
  },
  {
    id: 12,
    name: 'car model on each car',
    run: (d) => {
      const columns = d.prepare(`SELECT name FROM pragma_table_info('customers')`).all() as { name: string }[];
      if (!columns.some((column) => column.name === 'car_model')) {
        d.exec('ALTER TABLE customers ADD COLUMN car_model TEXT');
      }
    },
  },
  {
    id: 13,
    name: 'usernames for the seeded accounts',
    run: (d) => {
      // The seeded accounts had a phone but no username, and the sign-in form
      // sends whatever was typed in the username field — so on a fresh install
      // nobody could get in. Give them a name as well as a number.
      const seeded: [string, string][] = [
        ['Owner', 'owner'],
        ['Ravi', 'ravi'],
        ['Suresh', 'suresh'],
      ];
      const taken = d.prepare(`SELECT id FROM users WHERE lower(username) = lower(?)`);
      const assign = d.prepare(`UPDATE users SET username = ? WHERE name = ? AND username IS NULL`);
      for (const [name, username] of seeded) {
        if (taken.get(username)) continue;
        assign.run(username, name);
      }
    },
  },
];

function runMigrations() {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (id INTEGER PRIMARY KEY, name TEXT, applied_at TEXT NOT NULL DEFAULT (datetime('now')))`);
  const applied = new Set(
    (db.prepare('SELECT id FROM schema_migrations').all() as { id: number }[]).map((r) => r.id),
  );
  for (const m of migrations) {
    if (applied.has(m.id)) continue;
    const tx = db.transaction(() => {
      m.run(db);
      db.prepare('INSERT INTO schema_migrations (id, name) VALUES (?, ?)').run(m.id, m.name);
    });
    tx();
  }
}

runMigrations();

export default db;
