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
