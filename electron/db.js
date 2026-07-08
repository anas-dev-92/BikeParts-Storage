const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const Database = require('better-sqlite3');

let db;
let dataDirPath;

function init(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  dataDirPath = dataDir;
  const file = path.join(dataDir, 'bikeparts.db');
  db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  migrate();
  seed();
  return db;
}

function migrate() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      username      TEXT UNIQUE NOT NULL,
      display_name  TEXT,
      password_hash TEXT NOT NULL,
      role          TEXT NOT NULL CHECK (role IN ('admin','staff')),
      active        INTEGER NOT NULL DEFAULT 1,
      created_at    TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS parts (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      sku         TEXT UNIQUE NOT NULL,
      name        TEXT NOT NULL,
      name_lao    TEXT,
      category    TEXT,
      unit        TEXT DEFAULT 'pcs',
      min_stock   REAL DEFAULT 0,
      notes       TEXT,
      created_at  TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS customers (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      name        TEXT NOT NULL,
      phone       TEXT,
      notes       TEXT,
      created_at  TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS stock_movements (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      part_id     INTEGER NOT NULL REFERENCES parts(id) ON DELETE CASCADE,
      kind        TEXT NOT NULL CHECK (kind IN ('IN','OUT','PURCHASE','SALE','ADJUST','RETURN')),
      qty         REAL NOT NULL,
      unit_price  REAL,
      ref_table   TEXT,
      ref_id      INTEGER,
      note        TEXT,
      created_by  INTEGER REFERENCES users(id),
      created_at  TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_mov_part ON stock_movements(part_id);

    CREATE TABLE IF NOT EXISTS purchases (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      supplier    TEXT,
      doc_date    TEXT NOT NULL,
      total       REAL NOT NULL DEFAULT 0,
      notes       TEXT,
      created_by  INTEGER REFERENCES users(id),
      created_at  TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS purchase_items (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      purchase_id INTEGER NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
      part_id     INTEGER NOT NULL REFERENCES parts(id),
      qty         REAL NOT NULL,
      unit_cost   REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL REFERENCES customers(id),
      doc_date    TEXT NOT NULL,
      due_date    TEXT,
      notes       TEXT,
      created_by  INTEGER REFERENCES users(id),
      created_at  TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sales (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      customer    TEXT,
      doc_date    TEXT NOT NULL,
      total       REAL NOT NULL DEFAULT 0,
      notes       TEXT,
      created_by  INTEGER REFERENCES users(id),
      created_at  TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sale_items (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      sale_id     INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
      part_id     INTEGER NOT NULL REFERENCES parts(id),
      qty         REAL NOT NULL,
      unit_price  REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payments (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      sale_id     INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
      invoice_id  INTEGER REFERENCES invoices(id),
      amount      REAL NOT NULL,
      pay_date    TEXT NOT NULL,
      note        TEXT,
      created_by  INTEGER REFERENCES users(id),
      created_at  TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_pay_sale ON payments(sale_id);

    CREATE TABLE IF NOT EXISTS returns (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      sale_id     INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
      doc_date    TEXT NOT NULL,
      total       REAL NOT NULL DEFAULT 0,
      notes       TEXT,
      created_by  INTEGER REFERENCES users(id),
      created_at  TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_ret_sale ON returns(sale_id);

    CREATE TABLE IF NOT EXISTS return_items (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      return_id   INTEGER NOT NULL REFERENCES returns(id) ON DELETE CASCADE,
      part_id     INTEGER NOT NULL REFERENCES parts(id),
      qty         REAL NOT NULL,
      unit_price  REAL NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ritem_ret ON return_items(return_id);
    CREATE INDEX IF NOT EXISTS idx_sitem_sale ON sale_items(sale_id);
    CREATE INDEX IF NOT EXISTS idx_pitem_purchase ON purchase_items(purchase_id);

    CREATE TABLE IF NOT EXISTS settings (
      key    TEXT PRIMARY KEY,
      value  TEXT
    );
  `);

  // Column migrations for databases created before a column was added.
  // (CREATE TABLE IF NOT EXISTS above leaves existing tables untouched.)
  ensureColumn('parts', 'name_lao', 'TEXT');
  ensureColumn('parts', 'image_path', 'TEXT');
  ensureColumn('sales', 'customer_id', 'INTEGER REFERENCES customers(id)');
  ensureColumn('sales', 'invoice_id', 'INTEGER REFERENCES invoices(id)');
  ensureColumn('sales', 'due_date', 'TEXT');
  ensureColumn('payments', 'invoice_id', 'INTEGER REFERENCES invoices(id)');
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_sales_cust ON sales(customer_id);
    CREATE INDEX IF NOT EXISTS idx_sales_inv  ON sales(invoice_id);
  `);

  // Older databases have a stock_movements CHECK without 'RETURN'; SQLite can't
  // alter a CHECK, so rebuild the table once. (No other table references it.)
  // DROP-IF-EXISTS first so a crash mid-rebuild doesn't block every later start,
  // and the AUTOINCREMENT high-water mark is carried over explicitly.
  const smSql = db.prepare(
    `SELECT sql FROM sqlite_master WHERE type='table' AND name='stock_movements'`
  ).get()?.sql || '';
  if (!smSql.includes("'RETURN'")) {
    // sqlite_sequence only exists once an AUTOINCREMENT insert has happened
    const hasSeq = !!db.prepare(
      `SELECT 1 FROM sqlite_master WHERE type='table' AND name='sqlite_sequence'`
    ).get();
    db.pragma('foreign_keys = OFF');
    db.exec(`
      BEGIN;
      DROP TABLE IF EXISTS stock_movements_new;
      CREATE TABLE stock_movements_new (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        part_id     INTEGER NOT NULL REFERENCES parts(id) ON DELETE CASCADE,
        kind        TEXT NOT NULL CHECK (kind IN ('IN','OUT','PURCHASE','SALE','ADJUST','RETURN')),
        qty         REAL NOT NULL,
        unit_price  REAL,
        ref_table   TEXT,
        ref_id      INTEGER,
        note        TEXT,
        created_by  INTEGER REFERENCES users(id),
        created_at  TEXT DEFAULT (datetime('now'))
      );
      INSERT INTO stock_movements_new
        SELECT id, part_id, kind, qty, unit_price, ref_table, ref_id, note, created_by, created_at
        FROM stock_movements;
      ${hasSeq ? `INSERT OR REPLACE INTO sqlite_sequence (name, seq)
        SELECT 'stock_movements_new', seq FROM sqlite_sequence WHERE name = 'stock_movements';` : ''}
      DROP TABLE stock_movements;
      ALTER TABLE stock_movements_new RENAME TO stock_movements;
      CREATE INDEX IF NOT EXISTS idx_mov_part ON stock_movements(part_id);
      COMMIT;
    `);
    db.pragma('foreign_keys = ON');
  }

  // Views depend on the columns above, so (re)create them afterwards.
  db.exec(`
    DROP VIEW IF EXISTS v_part_stock;
    CREATE VIEW v_part_stock AS
      SELECT p.id AS part_id,
             p.sku,
             p.name,
             p.name_lao,
             p.image_path,
             p.category,
             p.unit,
             p.min_stock,
             COALESCE(SUM(
               CASE WHEN m.kind IN ('IN','PURCHASE','ADJUST','RETURN') THEN m.qty
                    WHEN m.kind IN ('OUT','SALE')                      THEN -m.qty
                    ELSE 0 END
             ), 0) AS qty_on_hand
      FROM parts p
      LEFT JOIN stock_movements m ON m.part_id = p.id
      GROUP BY p.id;

    DROP VIEW IF EXISTS v_sale_finance;
    CREATE VIEW v_sale_finance AS
      SELECT s.id AS sale_id,
             s.total,
             COALESCE(r.v, 0) AS returned,
             COALESCE(p.v, 0) AS paid,
             s.total - COALESCE(r.v, 0) - COALESCE(p.v, 0) AS balance,
             COALESCE(i.due_date, s.due_date) AS eff_due_date,
             CASE WHEN s.total - COALESCE(r.v, 0) - COALESCE(p.v, 0) > 0
                   AND COALESCE(i.due_date, s.due_date) IS NOT NULL
                   AND COALESCE(i.due_date, s.due_date) < date('now', 'localtime')
                  THEN 1 ELSE 0 END AS is_overdue
      FROM sales s
      LEFT JOIN invoices i ON i.id = s.invoice_id
      LEFT JOIN (SELECT sale_id, SUM(total)  AS v FROM returns  GROUP BY sale_id) r ON r.sale_id = s.id
      LEFT JOIN (SELECT sale_id, SUM(amount) AS v FROM payments GROUP BY sale_id) p ON p.sale_id = s.id;
  `);
}

// Add a column to an existing table if it isn't there yet (idempotent migration).
function ensureColumn(table, column, decl) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${decl}`);
  }
}

function seed() {
  const n = db.prepare(`SELECT COUNT(*) AS n FROM users`).get().n;
  if (n === 0) {
    db.prepare(
      `INSERT INTO users (username, display_name, password_hash, role)
       VALUES (?, ?, ?, 'admin')`
    ).run('admin', 'Administrator', hashPassword('admin'));
    console.log('[bikeparts] seeded default admin: username=admin password=admin (change it!)');
  }
}

// scrypt-based password hashing. No native deps. Format: scrypt$<saltHex>$<hashHex>
function hashPassword(plain) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(plain), salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}
function verifyPassword(plain, stored) {
  try {
    const [algo, saltHex, hashHex] = String(stored).split('$');
    if (algo !== 'scrypt') return false;
    const salt = Buffer.from(saltHex, 'hex');
    const expected = Buffer.from(hashHex, 'hex');
    const actual = crypto.scryptSync(String(plain), salt, expected.length);
    return crypto.timingSafeEqual(expected, actual);
  } catch { return false; }
}

function get() {
  if (!db) throw new Error('DB not initialized');
  return db;
}

function getDataDir() {
  if (!dataDirPath) throw new Error('DB not initialized');
  return dataDirPath;
}

module.exports = { init, get, getDataDir, hashPassword, verifyPassword };
