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

    CREATE TABLE IF NOT EXISTS stock_movements (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      part_id     INTEGER NOT NULL REFERENCES parts(id) ON DELETE CASCADE,
      kind        TEXT NOT NULL CHECK (kind IN ('IN','OUT','PURCHASE','SALE','ADJUST')),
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
  `);

  // Column migrations for databases created before a column was added.
  // (CREATE TABLE IF NOT EXISTS above leaves existing tables untouched.)
  ensureColumn('parts', 'name_lao', 'TEXT');
  ensureColumn('parts', 'image_path', 'TEXT');

  // The view depends on the columns above, so (re)create it afterwards.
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
               CASE WHEN m.kind IN ('IN','PURCHASE','ADJUST') THEN m.qty
                    WHEN m.kind IN ('OUT','SALE')            THEN -m.qty
                    ELSE 0 END
             ), 0) AS qty_on_hand
      FROM parts p
      LEFT JOIN stock_movements m ON m.part_id = p.id
      GROUP BY p.id;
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
