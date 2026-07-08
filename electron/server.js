const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const cors = require('cors');
const { get, getDataDir, hashPassword, verifyPassword } = require('./db');

function imagesDir() {
  const dir = path.join(getDataDir(), 'images');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
function backupsDir() {
  const dir = path.join(getDataDir(), 'backups');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
// Remove any stored image files for a part (any extension / version).
function removePartImages(id) {
  const dir = imagesDir();
  const re = new RegExp(`^part-${id}(-\\d+)?\\.(png|jpg|jpeg|webp|gif)$`, 'i');
  for (const f of fs.readdirSync(dir)) {
    if (re.test(f)) { try { fs.unlinkSync(path.join(dir, f)); } catch { /* ignore */ } }
  }
}

// Local calendar date (YYYY-MM-DD) — the shop runs on local time, not UTC.
function localToday() {
  return new Date().toLocaleDateString('en-CA');
}

// In-memory session store: token -> { user_id, username, role, display_name }
const sessions = new Map();

function newToken() { return crypto.randomBytes(24).toString('hex'); }

function authRequired(req, res, next) {
  const h = req.headers.authorization || '';
  const tok = h.startsWith('Bearer ') ? h.slice(7) : null;
  const ses = tok && sessions.get(tok);
  if (!ses) return res.status(401).json({ error: 'unauthorized' });
  req.user = ses;
  next();
}
function adminOnly(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'admin only' });
  next();
}

function buildApp() {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '15mb' })); // room for base64 part images

  app.get('/api/health', (req, res) => res.json({ ok: true }));

  // Part images — served unauthenticated so <img> tags work (API is 127.0.0.1 only).
  app.use('/img', express.static(imagesDir()));

  // --- Auth ----------------------------------------------------------------
  app.post('/api/auth/login', (req, res) => {
    const { username, password } = req.body || {};
    if (!username || !password) return res.status(400).json({ error: 'username and password required' });
    const row = get().prepare(
      `SELECT id, username, display_name, password_hash, role, active FROM users WHERE username = ?`
    ).get(String(username).trim());
    if (!row || !row.active || !verifyPassword(password, row.password_hash)) {
      return res.status(401).json({ error: 'invalid credentials' });
    }
    const token = newToken();
    const user = { user_id: row.id, username: row.username, display_name: row.display_name, role: row.role };
    sessions.set(token, user);
    res.json({ token, user });
  });

  app.post('/api/auth/logout', authRequired, (req, res) => {
    const tok = req.headers.authorization.slice(7);
    sessions.delete(tok);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', authRequired, (req, res) => res.json(req.user));

  app.post('/api/auth/change-password', authRequired, (req, res) => {
    const { old_password, new_password } = req.body || {};
    if (!new_password || new_password.length < 4) return res.status(400).json({ error: 'new password too short' });
    const row = get().prepare(`SELECT password_hash FROM users WHERE id = ?`).get(req.user.user_id);
    if (!verifyPassword(old_password, row.password_hash)) return res.status(401).json({ error: 'old password wrong' });
    get().prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(hashPassword(new_password), req.user.user_id);
    res.json({ ok: true });
  });

  // Everything below requires authentication.
  app.use('/api', authRequired);

  // --- Users (admin only) --------------------------------------------------
  app.get('/api/users', adminOnly, (req, res) => {
    res.json(get().prepare(
      `SELECT id, username, display_name, role, active, created_at FROM users ORDER BY username`
    ).all());
  });

  app.post('/api/users', adminOnly, (req, res) => {
    const { username, display_name, password, role } = req.body || {};
    if (!username || !password || !['admin', 'staff'].includes(role)) {
      return res.status(400).json({ error: 'username, password, role(admin|staff) required' });
    }
    try {
      const info = get().prepare(
        `INSERT INTO users (username, display_name, password_hash, role) VALUES (?, ?, ?, ?)`
      ).run(username.trim(), display_name || null, hashPassword(password), role);
      res.json({ id: info.lastInsertRowid });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  app.put('/api/users/:id', adminOnly, (req, res) => {
    const { display_name, role, active, password } = req.body || {};
    const id = Number(req.params.id);
    if (role && !['admin', 'staff'].includes(role)) return res.status(400).json({ error: 'bad role' });
    try {
      get().prepare(
        `UPDATE users SET display_name = ?, role = COALESCE(?, role), active = COALESCE(?, active) WHERE id = ?`
      ).run(display_name || null, role || null, active === undefined ? null : (active ? 1 : 0), id);
      if (password) {
        get().prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(hashPassword(password), id);
        // invalidate that user's sessions
        for (const [tok, ses] of sessions) if (ses.user_id === id) sessions.delete(tok);
      }
      res.json({ ok: true });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  app.delete('/api/users/:id', adminOnly, (req, res) => {
    const id = Number(req.params.id);
    if (id === req.user.user_id) return res.status(400).json({ error: 'cannot delete yourself' });
    const adminN = get().prepare(`SELECT COUNT(*) AS n FROM users WHERE role='admin' AND active=1 AND id != ?`).get(id).n;
    if (adminN === 0) return res.status(400).json({ error: 'must keep at least one active admin' });
    get().prepare(`DELETE FROM users WHERE id = ?`).run(id);
    for (const [tok, ses] of sessions) if (ses.user_id === id) sessions.delete(tok);
    res.json({ ok: true });
  });

  // --- Customers -----------------------------------------------------------
  // List with per-customer money aggregates. `owing` counts only positive sale
  // balances; `credit` is money the shop owes back (returns on paid sales) —
  // they are reported separately so a refund can never hide a real debt.
  app.get('/api/customers', (req, res) => {
    const q = (req.query.q || '').toString().trim();
    const sql = `
      SELECT c.*,
             COUNT(s.id)                 AS sale_count,
             COALESCE(SUM(f.total), 0)   AS total_sales,
             COALESCE(SUM(f.returned),0) AS returned,
             COALESCE(SUM(f.paid), 0)    AS paid,
             COALESCE(SUM(f.balance), 0) AS balance,
             COALESCE(SUM(CASE WHEN f.balance > 0 THEN f.balance ELSE 0 END), 0) AS owing,
             COALESCE(SUM(CASE WHEN f.balance < 0 THEN -f.balance ELSE 0 END), 0) AS credit,
             COALESCE(SUM(CASE WHEN f.is_overdue THEN f.balance ELSE 0 END), 0) AS overdue
      FROM customers c
      LEFT JOIN sales s ON s.customer_id = c.id
      LEFT JOIN v_sale_finance f ON f.sale_id = s.id
      ${q ? `WHERE c.name LIKE ? OR IFNULL(c.phone,'') LIKE ?` : ''}
      GROUP BY c.id
      ORDER BY c.name COLLATE NOCASE`;
    const stmt = get().prepare(sql);
    res.json(q ? stmt.all(`%${q}%`, `%${q}%`) : stmt.all());
  });

  app.get('/api/customers/:id', (req, res) => {
    const db = get();
    const customer = db.prepare(`SELECT * FROM customers WHERE id = ?`).get(req.params.id);
    if (!customer) return res.status(404).json({ error: 'not found' });
    const sales = db.prepare(
      `SELECT s.*, f.paid, f.returned, f.balance, f.is_overdue, f.eff_due_date
       FROM sales s JOIN v_sale_finance f ON f.sale_id = s.id
       WHERE s.customer_id = ?
       ORDER BY s.doc_date DESC, s.id DESC`
    ).all(req.params.id);
    const payments = db.prepare(
      `SELECT p.*, u.username AS created_by_user
       FROM payments p
       JOIN sales s ON s.id = p.sale_id
       LEFT JOIN users u ON u.id = p.created_by
       WHERE s.customer_id = ?
       ORDER BY p.pay_date DESC, p.id DESC`
    ).all(req.params.id);
    const returns = db.prepare(
      `SELECT r.* FROM returns r JOIN sales s ON s.id = r.sale_id
       WHERE s.customer_id = ?
       ORDER BY r.doc_date DESC, r.id DESC`
    ).all(req.params.id);
    res.json({ ...customer, sales, payments, returns });
  });

  app.post('/api/customers', (req, res) => {
    const { name, phone, notes } = req.body || {};
    if (!name || !String(name).trim()) return res.status(400).json({ error: 'name is required' });
    const info = get().prepare(
      `INSERT INTO customers (name, phone, notes) VALUES (?, ?, ?)`
    ).run(String(name).trim(), phone || null, notes || null);
    res.json({ id: info.lastInsertRowid });
  });

  app.put('/api/customers/:id', (req, res) => {
    const { name, phone, notes } = req.body || {};
    if (!name || !String(name).trim()) return res.status(400).json({ error: 'name is required' });
    get().prepare(`UPDATE customers SET name = ?, phone = ?, notes = ? WHERE id = ?`)
      .run(String(name).trim(), phone || null, notes || null, req.params.id);
    res.json({ ok: true });
  });

  app.delete('/api/customers/:id', adminOnly, (req, res) => {
    const db = get();
    const sales = db.prepare(`SELECT COUNT(*) AS n FROM sales WHERE customer_id = ?`).get(req.params.id).n;
    if (sales > 0) return res.status(400).json({ error: 'customer has sales — cannot delete' });
    const invoices = db.prepare(`SELECT COUNT(*) AS n FROM invoices WHERE customer_id = ?`).get(req.params.id).n;
    if (invoices > 0) return res.status(400).json({ error: 'customer has invoices — delete those first' });
    try {
      db.prepare(`DELETE FROM customers WHERE id = ?`).run(req.params.id);
      res.json({ ok: true });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  // --- Parts ---------------------------------------------------------------
  app.get('/api/parts', (req, res) => {
    const q = (req.query.q || '').toString().trim();
    const db = get();
    const rows = q
      ? db.prepare(
          `SELECT * FROM v_part_stock
           WHERE sku LIKE ? OR name LIKE ? OR IFNULL(name_lao,'') LIKE ? OR IFNULL(category,'') LIKE ?
           ORDER BY name`
        ).all(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`)
      : db.prepare(`SELECT * FROM v_part_stock ORDER BY name`).all();
    res.json(rows);
  });

  app.get('/api/parts/:id', (req, res) => {
    const row = get().prepare(`SELECT * FROM v_part_stock WHERE part_id = ?`).get(req.params.id);
    if (!row) return res.status(404).json({ error: 'not found' });
    res.json(row);
  });

  app.post('/api/parts', (req, res) => {
    const { sku, name, name_lao, category, unit, min_stock, notes } = req.body || {};
    if (!sku || !name) return res.status(400).json({ error: 'sku and name are required' });
    try {
      const info = get().prepare(
        `INSERT INTO parts (sku, name, name_lao, category, unit, min_stock, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(sku, name, name_lao || null, category || null, unit || 'pcs', min_stock || 0, notes || null);
      res.json({ id: info.lastInsertRowid });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  app.put('/api/parts/:id', (req, res) => {
    const { sku, name, name_lao, category, unit, min_stock, notes } = req.body || {};
    try {
      get().prepare(
        `UPDATE parts SET sku=?, name=?, name_lao=?, category=?, unit=?, min_stock=?, notes=? WHERE id=?`
      ).run(sku, name, name_lao || null, category || null, unit || 'pcs', min_stock || 0, notes || null, req.params.id);
      res.json({ ok: true });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  app.delete('/api/parts/:id', adminOnly, (req, res) => {
    try {
      get().prepare(`DELETE FROM parts WHERE id = ?`).run(req.params.id);
      removePartImages(req.params.id);
      res.json({ ok: true });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  // Upload (replace) a part's image. Body: { data: "data:image/...;base64,..." }
  app.post('/api/parts/:id/image', (req, res) => {
    const { data } = req.body || {};
    const m = /^data:image\/(png|jpe?g|webp|gif);base64,(.+)$/i.exec(String(data || ''));
    if (!m) return res.status(400).json({ error: 'expected a PNG/JPG/WEBP/GIF image' });
    const part = get().prepare(`SELECT id FROM parts WHERE id = ?`).get(req.params.id);
    if (!part) return res.status(404).json({ error: 'part not found' });
    try {
      const ext = m[1].toLowerCase() === 'jpeg' ? 'jpg' : m[1].toLowerCase();
      const buf = Buffer.from(m[2], 'base64');
      removePartImages(req.params.id); // drop any previous image/version
      const file = `part-${req.params.id}-${Date.now()}.${ext}`; // versioned name busts img cache
      fs.writeFileSync(path.join(imagesDir(), file), buf);
      get().prepare(`UPDATE parts SET image_path = ? WHERE id = ?`).run(file, req.params.id);
      res.json({ ok: true, image_path: file });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  app.delete('/api/parts/:id/image', (req, res) => {
    try {
      removePartImages(req.params.id);
      get().prepare(`UPDATE parts SET image_path = NULL WHERE id = ?`).run(req.params.id);
      res.json({ ok: true });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  // --- Stock movements (manual IN / OUT / ADJUST) --------------------------
  app.get('/api/movements', (req, res) => {
    const partId = req.query.part_id;
    const sql = `
      SELECT m.*, p.sku, p.name, p.name_lao, u.username AS created_by_user
      FROM stock_movements m
      JOIN parts p ON p.id = m.part_id
      LEFT JOIN users u ON u.id = m.created_by
      ${partId ? 'WHERE m.part_id = ?' : ''}
      ORDER BY m.created_at DESC, m.id DESC
      LIMIT 500`;
    const rows = partId ? get().prepare(sql).all(partId) : get().prepare(sql).all();
    res.json(rows);
  });

  app.post('/api/movements', (req, res) => {
    const { part_id, kind, qty, unit_price, note } = req.body || {};
    if (!part_id || !kind || !qty) return res.status(400).json({ error: 'part_id, kind, qty required' });
    if (!['IN', 'OUT', 'ADJUST'].includes(kind)) return res.status(400).json({ error: 'kind must be IN/OUT/ADJUST' });
    try {
      const info = get().prepare(
        `INSERT INTO stock_movements (part_id, kind, qty, unit_price, note, created_by)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(part_id, kind, Math.abs(Number(qty)), unit_price ?? null, note || null, req.user.user_id);
      res.json({ id: info.lastInsertRowid });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  // --- Purchases -----------------------------------------------------------
  app.get('/api/purchases', (req, res) => {
    const rows = get().prepare(
      `SELECT pu.*, u.username AS created_by_user
       FROM purchases pu LEFT JOIN users u ON u.id = pu.created_by
       ORDER BY pu.doc_date DESC, pu.id DESC`
    ).all();
    res.json(rows);
  });

  app.get('/api/purchases/:id', (req, res) => {
    const head = get().prepare(`SELECT * FROM purchases WHERE id = ?`).get(req.params.id);
    if (!head) return res.status(404).json({ error: 'not found' });
    const items = get().prepare(
      `SELECT pi.*, p.sku, p.name, p.name_lao FROM purchase_items pi
       JOIN parts p ON p.id = pi.part_id WHERE pi.purchase_id = ?`
    ).all(req.params.id);
    res.json({ ...head, items });
  });

  app.post('/api/purchases', (req, res) => {
    const { supplier, doc_date, notes, items } = req.body || {};
    if (!doc_date || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'doc_date and items[] required' });
    }
    const db = get();
    const uid = req.user.user_id;
    const tx = db.transaction(() => {
      const total = items.reduce((s, i) => s + Number(i.qty) * Number(i.unit_cost), 0);
      const info = db.prepare(
        `INSERT INTO purchases (supplier, doc_date, total, notes, created_by) VALUES (?, ?, ?, ?, ?)`
      ).run(supplier || null, doc_date, total, notes || null, uid);
      const pid = info.lastInsertRowid;
      const insItem = db.prepare(
        `INSERT INTO purchase_items (purchase_id, part_id, qty, unit_cost) VALUES (?, ?, ?, ?)`
      );
      const insMov = db.prepare(
        `INSERT INTO stock_movements (part_id, kind, qty, unit_price, ref_table, ref_id, note, created_by)
         VALUES (?, 'PURCHASE', ?, ?, 'purchases', ?, ?, ?)`
      );
      for (const it of items) {
        insItem.run(pid, it.part_id, Number(it.qty), Number(it.unit_cost));
        insMov.run(it.part_id, Number(it.qty), Number(it.unit_cost), pid, supplier || null, uid);
      }
      return pid;
    });
    try {
      res.json({ id: tx() });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  app.delete('/api/purchases/:id', adminOnly, (req, res) => {
    const db = get();
    const tx = db.transaction(() => {
      db.prepare(`DELETE FROM stock_movements WHERE ref_table='purchases' AND ref_id=?`).run(req.params.id);
      db.prepare(`DELETE FROM purchases WHERE id=?`).run(req.params.id);
    });
    try { tx(); res.json({ ok: true }); } catch (e) { res.status(400).json({ error: e.message }); }
  });

  // --- Sales ---------------------------------------------------------------
  // Optional filters: ?customer_id=N  ?uninvoiced=1 (for building invoices)
  app.get('/api/sales', (req, res) => {
    const wh = [];
    const args = [];
    if (req.query.customer_id) { wh.push('s.customer_id = ?'); args.push(req.query.customer_id); }
    if (req.query.uninvoiced) wh.push('s.invoice_id IS NULL');
    const rows = get().prepare(
      `SELECT s.*, u.username AS created_by_user,
              COALESCE(c.name, s.customer) AS customer_name, c.phone AS customer_phone,
              f.paid, f.returned, f.balance, f.is_overdue, f.eff_due_date
       FROM sales s
       LEFT JOIN users u ON u.id = s.created_by
       LEFT JOIN customers c ON c.id = s.customer_id
       JOIN v_sale_finance f ON f.sale_id = s.id
       ${wh.length ? 'WHERE ' + wh.join(' AND ') : ''}
       ORDER BY s.doc_date DESC, s.id DESC`
    ).all(...args);
    res.json(rows);
  });

  app.get('/api/sales/:id', (req, res) => {
    const db = get();
    const head = db.prepare(
      `SELECT s.*, COALESCE(c.name, s.customer) AS customer_name, c.phone AS customer_phone,
              f.paid, f.returned, f.balance, f.is_overdue, f.eff_due_date
       FROM sales s
       LEFT JOIN customers c ON c.id = s.customer_id
       JOIN v_sale_finance f ON f.sale_id = s.id
       WHERE s.id = ?`
    ).get(req.params.id);
    if (!head) return res.status(404).json({ error: 'not found' });
    // returned_qty lets the UI compute how much of each line can still be returned
    const items = db.prepare(
      `SELECT si.*, p.sku, p.name, p.name_lao,
              COALESCE((SELECT SUM(ri.qty) FROM return_items ri
                        JOIN returns r ON r.id = ri.return_id
                        WHERE r.sale_id = si.sale_id AND ri.part_id = si.part_id), 0) AS returned_qty
       FROM sale_items si
       JOIN parts p ON p.id = si.part_id WHERE si.sale_id = ?`
    ).all(req.params.id);
    const payments = db.prepare(
      `SELECT p.*, u.username AS created_by_user FROM payments p
       LEFT JOIN users u ON u.id = p.created_by
       WHERE p.sale_id = ? ORDER BY p.pay_date, p.id`
    ).all(req.params.id);
    const returns = db.prepare(
      `SELECT * FROM returns WHERE sale_id = ? ORDER BY doc_date, id`
    ).all(req.params.id);
    res.json({ ...head, items, payments, returns });
  });

  // Body: { customer_id?, customer?, doc_date, due_date?, paid_amount?, notes, items[] }
  // customer_id links a saved customer; plain `customer` text stays for walk-ins.
  app.post('/api/sales', (req, res) => {
    const { customer, customer_id, doc_date, due_date, paid_amount, notes, items } = req.body || {};
    if (!doc_date || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'doc_date and items[] required' });
    }
    const db = get();
    const uid = req.user.user_id;
    const tx = db.transaction(() => {
      let custName = null;
      if (customer_id) {
        const c = db.prepare(`SELECT id, name FROM customers WHERE id = ?`).get(customer_id);
        if (!c) throw new Error('customer not found');
        custName = c.name;
      }
      const stockStmt = db.prepare(`SELECT qty_on_hand FROM v_part_stock WHERE part_id = ?`);
      for (const it of items) {
        const row = stockStmt.get(it.part_id);
        if (!row) throw new Error(`Part ${it.part_id} not found`);
        if (Number(row.qty_on_hand) < Number(it.qty)) {
          throw new Error(`Not enough stock for part_id ${it.part_id}: have ${row.qty_on_hand}, need ${it.qty}`);
        }
      }
      const total = items.reduce((s, i) => s + Number(i.qty) * Number(i.unit_price), 0);
      const paid = Number(paid_amount || 0);
      if (paid < 0) throw new Error('paid amount cannot be negative');
      if (paid > total) throw new Error('paid amount cannot exceed the total');
      const info = db.prepare(
        `INSERT INTO sales (customer, customer_id, doc_date, due_date, total, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(customer || null, customer_id || null, doc_date, due_date || null, total, notes || null, uid);
      const sid = info.lastInsertRowid;
      const insItem = db.prepare(
        `INSERT INTO sale_items (sale_id, part_id, qty, unit_price) VALUES (?, ?, ?, ?)`
      );
      const insMov = db.prepare(
        `INSERT INTO stock_movements (part_id, kind, qty, unit_price, ref_table, ref_id, note, created_by)
         VALUES (?, 'SALE', ?, ?, 'sales', ?, ?, ?)`
      );
      for (const it of items) {
        insItem.run(sid, it.part_id, Number(it.qty), Number(it.unit_price));
        insMov.run(it.part_id, Number(it.qty), Number(it.unit_price), sid, customer || custName, uid);
      }
      if (paid > 0) {
        db.prepare(
          `INSERT INTO payments (sale_id, amount, pay_date, note, created_by) VALUES (?, ?, ?, ?, ?)`
        ).run(sid, paid, doc_date, 'At sale', uid);
      }
      return sid;
    });
    try {
      res.json({ id: tx() });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  // Edit the credit terms of an existing sale (items are immutable — use a
  // return or delete the sale instead).
  app.put('/api/sales/:id', (req, res) => {
    const { due_date, notes } = req.body || {};
    const sale = get().prepare(`SELECT id FROM sales WHERE id = ?`).get(req.params.id);
    if (!sale) return res.status(404).json({ error: 'not found' });
    get().prepare(`UPDATE sales SET due_date = ?, notes = ? WHERE id = ?`)
      .run(due_date || null, notes || null, req.params.id);
    res.json({ ok: true });
  });

  app.delete('/api/sales/:id', adminOnly, (req, res) => {
    const db = get();
    const tx = db.transaction(() => {
      // returns/payments rows cascade with the sale; their stock movements don't, so clear them here
      const rets = db.prepare(`SELECT id FROM returns WHERE sale_id = ?`).all(req.params.id);
      const delRetMov = db.prepare(`DELETE FROM stock_movements WHERE ref_table='returns' AND ref_id=?`);
      for (const r of rets) delRetMov.run(r.id);
      db.prepare(`DELETE FROM stock_movements WHERE ref_table='sales' AND ref_id=?`).run(req.params.id);
      db.prepare(`DELETE FROM sales WHERE id=?`).run(req.params.id);
    });
    try { tx(); res.json({ ok: true }); } catch (e) { res.status(400).json({ error: e.message }); }
  });

  // --- Payments ------------------------------------------------------------
  app.get('/api/payments', (req, res) => {
    const wh = [];
    const args = [];
    if (req.query.sale_id) { wh.push('p.sale_id = ?'); args.push(req.query.sale_id); }
    if (req.query.customer_id) { wh.push('s.customer_id = ?'); args.push(req.query.customer_id); }
    const rows = get().prepare(
      `SELECT p.*, s.doc_date AS sale_date, COALESCE(c.name, s.customer) AS customer_name,
              u.username AS created_by_user
       FROM payments p
       JOIN sales s ON s.id = p.sale_id
       LEFT JOIN customers c ON c.id = s.customer_id
       LEFT JOIN users u ON u.id = p.created_by
       ${wh.length ? 'WHERE ' + wh.join(' AND ') : ''}
       ORDER BY p.pay_date DESC, p.id DESC LIMIT 500`
    ).all(...args);
    res.json(rows);
  });

  app.post('/api/payments', (req, res) => {
    const { sale_id, amount, pay_date, note } = req.body || {};
    const amt = Number(amount);
    if (!sale_id || !amt || amt <= 0) return res.status(400).json({ error: 'sale_id and a positive amount required' });
    const fin = get().prepare(`SELECT balance FROM v_sale_finance WHERE sale_id = ?`).get(sale_id);
    if (!fin) return res.status(404).json({ error: 'sale not found' });
    if (amt > fin.balance + 0.001) {
      return res.status(400).json({ error: `amount exceeds remaining balance (${fin.balance})` });
    }
    const info = get().prepare(
      `INSERT INTO payments (sale_id, amount, pay_date, note, created_by) VALUES (?, ?, ?, ?, ?)`
    ).run(sale_id, amt, pay_date || localToday(), note || null, req.user.user_id);
    res.json({ id: info.lastInsertRowid });
  });

  app.delete('/api/payments/:id', adminOnly, (req, res) => {
    get().prepare(`DELETE FROM payments WHERE id = ?`).run(req.params.id);
    res.json({ ok: true });
  });

  // --- Invoices (group several sales of one customer into one document) -----
  app.get('/api/invoices', (req, res) => {
    const rows = get().prepare(
      `SELECT i.*, c.name AS customer_name, c.phone AS customer_phone,
              COUNT(s.id)                 AS sale_count,
              COALESCE(SUM(f.total), 0)   AS total,
              COALESCE(SUM(f.returned),0) AS returned,
              COALESCE(SUM(f.paid), 0)    AS paid,
              COALESCE(SUM(f.balance), 0) AS balance,
              CASE WHEN COALESCE(SUM(f.balance),0) > 0 AND i.due_date IS NOT NULL
                    AND i.due_date < date('now','localtime')
                   THEN 1 ELSE 0 END AS is_overdue
       FROM invoices i
       JOIN customers c ON c.id = i.customer_id
       LEFT JOIN sales s ON s.invoice_id = i.id
       LEFT JOIN v_sale_finance f ON f.sale_id = s.id
       GROUP BY i.id
       ORDER BY i.doc_date DESC, i.id DESC`
    ).all();
    res.json(rows);
  });

  app.get('/api/invoices/:id', (req, res) => {
    const db = get();
    const head = db.prepare(
      `SELECT i.*, c.name AS customer_name, c.phone AS customer_phone
       FROM invoices i JOIN customers c ON c.id = i.customer_id WHERE i.id = ?`
    ).get(req.params.id);
    if (!head) return res.status(404).json({ error: 'not found' });
    const sales = db.prepare(
      `SELECT s.*, f.paid, f.returned, f.balance
       FROM sales s JOIN v_sale_finance f ON f.sale_id = s.id
       WHERE s.invoice_id = ? ORDER BY s.doc_date, s.id`
    ).all(req.params.id);
    const items = db.prepare(
      `SELECT si.*, p.sku, p.name, p.name_lao
       FROM sale_items si JOIN parts p ON p.id = si.part_id
       WHERE si.sale_id IN (SELECT id FROM sales WHERE invoice_id = ?)
       ORDER BY si.sale_id, si.id`
    ).all(req.params.id);
    const total    = sales.reduce((s, x) => s + x.total, 0);
    const paid     = sales.reduce((s, x) => s + x.paid, 0);
    const returned = sales.reduce((s, x) => s + x.returned, 0);
    res.json({ ...head, sales, items, total, paid, returned, balance: total - returned - paid });
  });

  // Body: { customer_id, sale_ids[], doc_date, due_date?, notes? }
  app.post('/api/invoices', (req, res) => {
    const { customer_id, sale_ids, doc_date, due_date, notes } = req.body || {};
    if (!customer_id || !doc_date || !Array.isArray(sale_ids) || sale_ids.length === 0) {
      return res.status(400).json({ error: 'customer_id, doc_date and sale_ids[] required' });
    }
    const db = get();
    const tx = db.transaction(() => {
      const c = db.prepare(`SELECT id FROM customers WHERE id = ?`).get(customer_id);
      if (!c) throw new Error('customer not found');
      const marks = sale_ids.map(() => '?').join(',');
      const rows = db.prepare(
        `SELECT id, customer_id, invoice_id FROM sales WHERE id IN (${marks})`
      ).all(...sale_ids);
      if (rows.length !== sale_ids.length) throw new Error('some sales were not found');
      for (const s of rows) {
        if (s.invoice_id) throw new Error(`sale #${s.id} is already on invoice #${s.invoice_id}`);
        if (s.customer_id !== Number(customer_id)) throw new Error(`sale #${s.id} belongs to a different customer`);
      }
      const info = db.prepare(
        `INSERT INTO invoices (customer_id, doc_date, due_date, notes, created_by) VALUES (?, ?, ?, ?, ?)`
      ).run(customer_id, doc_date, due_date || null, notes || null, req.user.user_id);
      const iid = info.lastInsertRowid;
      // the invoice's due_date takes effect via v_sale_finance.eff_due_date —
      // sales keep their own due_date, so deleting the invoice restores it
      db.prepare(`UPDATE sales SET invoice_id = ? WHERE id IN (${marks})`).run(iid, ...sale_ids);
      return iid;
    });
    try { res.json({ id: tx() }); } catch (e) { res.status(400).json({ error: e.message }); }
  });

  // Edit an invoice's due date / notes (its sales pick the change up via
  // v_sale_finance.eff_due_date).
  app.put('/api/invoices/:id', (req, res) => {
    const { due_date, notes } = req.body || {};
    const inv = get().prepare(`SELECT id FROM invoices WHERE id = ?`).get(req.params.id);
    if (!inv) return res.status(404).json({ error: 'not found' });
    get().prepare(`UPDATE invoices SET due_date = ?, notes = ? WHERE id = ?`)
      .run(due_date || null, notes || null, req.params.id);
    res.json({ ok: true });
  });

  // Pay towards an invoice: allocates across its unpaid sales, oldest first.
  app.post('/api/invoices/:id/pay', (req, res) => {
    const { amount, pay_date, note } = req.body || {};
    const amt = Number(amount);
    if (!amt || amt <= 0) return res.status(400).json({ error: 'a positive amount is required' });
    const db = get();
    const tx = db.transaction(() => {
      const inv = db.prepare(`SELECT id FROM invoices WHERE id = ?`).get(req.params.id);
      if (!inv) throw new Error('invoice not found');
      const open = db.prepare(
        `SELECT s.id, f.balance FROM sales s JOIN v_sale_finance f ON f.sale_id = s.id
         WHERE s.invoice_id = ? AND f.balance > 0 ORDER BY s.doc_date, s.id`
      ).all(req.params.id);
      const totalDue = open.reduce((s, x) => s + x.balance, 0);
      if (amt > totalDue + 0.001) throw new Error(`amount exceeds invoice balance (${totalDue})`);
      const ins = db.prepare(
        `INSERT INTO payments (sale_id, invoice_id, amount, pay_date, note, created_by) VALUES (?, ?, ?, ?, ?, ?)`
      );
      let remaining = amt;
      for (const s of open) {
        if (remaining <= 0) break;
        const pay = Math.min(s.balance, remaining);
        ins.run(s.id, req.params.id, pay, pay_date || localToday(), note || `Invoice #${req.params.id}`, req.user.user_id);
        remaining -= pay;
      }
    });
    try { tx(); res.json({ ok: true }); } catch (e) { res.status(400).json({ error: e.message }); }
  });

  // Deleting an invoice only un-groups the sales; sales and payments stay.
  app.delete('/api/invoices/:id', adminOnly, (req, res) => {
    const db = get();
    const tx = db.transaction(() => {
      db.prepare(`UPDATE sales SET invoice_id = NULL WHERE invoice_id = ?`).run(req.params.id);
      db.prepare(`UPDATE payments SET invoice_id = NULL WHERE invoice_id = ?`).run(req.params.id);
      db.prepare(`DELETE FROM invoices WHERE id = ?`).run(req.params.id);
    });
    try { tx(); res.json({ ok: true }); } catch (e) { res.status(400).json({ error: e.message }); }
  });

  // --- Returns ---------------------------------------------------------------
  app.get('/api/returns', (req, res) => {
    const rows = get().prepare(
      `SELECT r.*, COALESCE(c.name, s.customer) AS customer_name, s.doc_date AS sale_date,
              u.username AS created_by_user
       FROM returns r
       JOIN sales s ON s.id = r.sale_id
       LEFT JOIN customers c ON c.id = s.customer_id
       LEFT JOIN users u ON u.id = r.created_by
       ORDER BY r.doc_date DESC, r.id DESC`
    ).all();
    res.json(rows);
  });

  app.get('/api/returns/:id', (req, res) => {
    const db = get();
    const head = db.prepare(
      `SELECT r.*, COALESCE(c.name, s.customer) AS customer_name, s.doc_date AS sale_date
       FROM returns r
       JOIN sales s ON s.id = r.sale_id
       LEFT JOIN customers c ON c.id = s.customer_id
       WHERE r.id = ?`
    ).get(req.params.id);
    if (!head) return res.status(404).json({ error: 'not found' });
    const items = db.prepare(
      `SELECT ri.*, p.sku, p.name, p.name_lao
       FROM return_items ri JOIN parts p ON p.id = ri.part_id WHERE ri.return_id = ?`
    ).all(req.params.id);
    res.json({ ...head, items });
  });

  // Body: { sale_id, doc_date, notes?, items: [{ part_id, qty }] }
  // Price is taken from the original sale (weighted average per part).
  app.post('/api/returns', (req, res) => {
    const { sale_id, doc_date, notes, items } = req.body || {};
    if (!sale_id || !doc_date || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'sale_id, doc_date and items[] required' });
    }
    const db = get();
    const uid = req.user.user_id;
    const tx = db.transaction(() => {
      const sale = db.prepare(`SELECT id, customer FROM sales WHERE id = ?`).get(sale_id);
      if (!sale) throw new Error('sale not found');
      const sold = new Map(db.prepare(
        `SELECT part_id, SUM(qty) AS qty, SUM(qty * unit_price) / SUM(qty) AS price
         FROM sale_items WHERE sale_id = ? GROUP BY part_id`
      ).all(sale_id).map(r => [r.part_id, r]));
      const already = new Map(db.prepare(
        `SELECT ri.part_id, SUM(ri.qty) AS qty
         FROM return_items ri JOIN returns r ON r.id = ri.return_id
         WHERE r.sale_id = ? GROUP BY ri.part_id`
      ).all(sale_id).map(r => [r.part_id, r.qty]));

      let total = 0;
      const lines = [];
      for (const it of items) {
        const qty = Number(it.qty);
        if (!qty || qty <= 0) continue;
        const s = sold.get(Number(it.part_id));
        if (!s) throw new Error(`part ${it.part_id} is not on sale #${sale_id}`);
        const remaining = s.qty - (already.get(Number(it.part_id)) || 0);
        if (qty > remaining + 0.001) {
          throw new Error(`cannot return ${qty} of part ${it.part_id}: only ${remaining} left to return`);
        }
        lines.push({ part_id: Number(it.part_id), qty, unit_price: s.price });
        total += qty * s.price;
      }
      if (lines.length === 0) throw new Error('nothing to return');

      const info = db.prepare(
        `INSERT INTO returns (sale_id, doc_date, total, notes, created_by) VALUES (?, ?, ?, ?, ?)`
      ).run(sale_id, doc_date, total, notes || null, uid);
      const rid = info.lastInsertRowid;
      const insItem = db.prepare(
        `INSERT INTO return_items (return_id, part_id, qty, unit_price) VALUES (?, ?, ?, ?)`
      );
      const insMov = db.prepare(
        `INSERT INTO stock_movements (part_id, kind, qty, unit_price, ref_table, ref_id, note, created_by)
         VALUES (?, 'RETURN', ?, ?, 'returns', ?, ?, ?)`
      );
      for (const l of lines) {
        insItem.run(rid, l.part_id, l.qty, l.unit_price);
        insMov.run(l.part_id, l.qty, l.unit_price, rid, `Return of sale #${sale_id}`, uid);
      }
      return rid;
    });
    try { res.json({ id: tx() }); } catch (e) { res.status(400).json({ error: e.message }); }
  });

  app.delete('/api/returns/:id', adminOnly, (req, res) => {
    const db = get();
    const tx = db.transaction(() => {
      db.prepare(`DELETE FROM stock_movements WHERE ref_table='returns' AND ref_id=?`).run(req.params.id);
      db.prepare(`DELETE FROM returns WHERE id=?`).run(req.params.id);
    });
    try { tx(); res.json({ ok: true }); } catch (e) { res.status(400).json({ error: e.message }); }
  });

  // --- Reports ---------------------------------------------------------------
  // Daily and monthly sales (returns netted out) share one query; only the
  // period expression differs. ?from=YYYY-MM-DD&to=YYYY-MM-DD
  function salesReport(periodExpr) {
    return (req, res) => {
      const from = req.query.from || '0000-01-01';
      const to = req.query.to || '9999-12-31';
      const rows = get().prepare(
        `SELECT period, SUM(orders) AS orders, SUM(sales) AS sales, SUM(returns) AS returns,
                SUM(sales) - SUM(returns) AS net
         FROM (
           SELECT ${periodExpr} AS period, 1 AS orders, total AS sales, 0 AS returns
           FROM sales WHERE doc_date BETWEEN ? AND ?
           UNION ALL
           SELECT ${periodExpr}, 0, 0, total
           FROM returns WHERE doc_date BETWEEN ? AND ?
         )
         GROUP BY period ORDER BY period`
      ).all(from, to, from, to);
      res.json(rows);
    };
  }
  app.get('/api/reports/daily', salesReport('doc_date'));
  app.get('/api/reports/monthly', salesReport(`substr(doc_date, 1, 7)`));

  // Per-part sales for a period: qty sold, revenue, returns, net.
  app.get('/api/reports/parts', (req, res) => {
    const from = req.query.from || '0000-01-01';
    const to = req.query.to || '9999-12-31';
    const sold = get().prepare(
      `SELECT si.part_id, p.sku, p.name, p.name_lao,
              SUM(si.qty) AS qty_sold, SUM(si.qty * si.unit_price) AS revenue
       FROM sale_items si
       JOIN sales s ON s.id = si.sale_id
       JOIN parts p ON p.id = si.part_id
       WHERE s.doc_date BETWEEN ? AND ?
       GROUP BY si.part_id`
    ).all(from, to);
    const ret = get().prepare(
      `SELECT ri.part_id, p.sku, p.name, p.name_lao,
              SUM(ri.qty) AS qty_returned, SUM(ri.qty * ri.unit_price) AS refunded
       FROM return_items ri
       JOIN returns r ON r.id = ri.return_id
       JOIN parts p ON p.id = ri.part_id
       WHERE r.doc_date BETWEEN ? AND ?
       GROUP BY ri.part_id`
    ).all(from, to);
    const map = new Map();
    for (const r of sold) map.set(r.part_id, { ...r, qty_returned: 0, refunded: 0 });
    for (const r of ret) {
      const row = map.get(r.part_id) ||
        { part_id: r.part_id, sku: r.sku, name: r.name, name_lao: r.name_lao, qty_sold: 0, revenue: 0, qty_returned: 0, refunded: 0 };
      row.qty_returned = r.qty_returned;
      row.refunded = r.refunded;
      map.set(r.part_id, row);
    }
    const rows = [...map.values()]
      .map(r => ({ ...r, net_qty: r.qty_sold - r.qty_returned, net_revenue: r.revenue - r.refunded }))
      .sort((a, b) => b.net_revenue - a.net_revenue);
    res.json(rows);
  });

  // --- Settings (shop identity shown on printed documents) ------------------
  const SETTING_KEYS = ['shop_name', 'shop_phone', 'shop_address', 'receipt_footer'];

  app.get('/api/settings', (req, res) => {
    const rows = get().prepare(`SELECT key, value FROM settings`).all();
    const out = {};
    for (const r of rows) out[r.key] = r.value;
    res.json(out);
  });

  app.put('/api/settings', adminOnly, (req, res) => {
    const body = req.body || {};
    const up = get().prepare(
      `INSERT INTO settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    );
    const tx = get().transaction(() => {
      for (const k of SETTING_KEYS) {
        if (k in body) up.run(k, String(body[k] ?? '').trim() || null);
      }
    });
    try { tx(); res.json({ ok: true }); } catch (e) { res.status(400).json({ error: e.message }); }
  });

  // --- Dashboard summary ---------------------------------------------------
  app.get('/api/summary', (req, res) => {
    const db = get();
    const today = localToday();
    const monthStart = today.slice(0, 7) + '-01';
    const parts = db.prepare(`SELECT COUNT(*) AS n FROM parts`).get().n;
    const lowStock = db.prepare(
      `SELECT COUNT(*) AS n FROM v_part_stock WHERE qty_on_hand <= min_stock AND min_stock > 0`
    ).get().n;
    const purchasesMtd = db.prepare(`SELECT IFNULL(SUM(total),0) AS s FROM purchases WHERE doc_date >= ?`).get(monthStart).s;
    const salesMtd     = db.prepare(`SELECT IFNULL(SUM(total),0) AS s FROM sales     WHERE doc_date >= ?`).get(monthStart).s;
    const salesToday   = db.prepare(`SELECT IFNULL(SUM(total),0) AS s FROM sales     WHERE doc_date = ?`).get(today).s;
    const outstanding = db.prepare(
      `SELECT IFNULL(SUM(balance),0) AS s FROM v_sale_finance WHERE balance > 0`
    ).get().s;
    const overdue = db.prepare(
      `SELECT IFNULL(SUM(balance),0) AS s FROM v_sale_finance WHERE is_overdue`
    ).get().s;
    res.json({ parts, lowStock, purchasesMtd, salesMtd, salesToday, outstanding, overdue });
  });

  // --- Backup (admin only) -------------------------------------------------
  // Uses SQLite's online backup so it's safe even while the app is running.
  app.post('/api/backup', adminOnly, async (req, res) => {
    try {
      const dir = backupsDir();
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const file = `bikeparts-${stamp}.db`;
      await get().backup(path.join(dir, file));
      res.json({ ok: true, file, dir, path: path.join(dir, file) });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  return app;
}

function start(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const app = buildApp();
    const srv = app.listen(port, host, () => resolve(srv));
  });
}

module.exports = { buildApp, start };
