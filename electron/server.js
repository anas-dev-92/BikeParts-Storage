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
  app.get('/api/sales', (req, res) => {
    const rows = get().prepare(
      `SELECT s.*, u.username AS created_by_user
       FROM sales s LEFT JOIN users u ON u.id = s.created_by
       ORDER BY s.doc_date DESC, s.id DESC`
    ).all();
    res.json(rows);
  });

  app.get('/api/sales/:id', (req, res) => {
    const head = get().prepare(`SELECT * FROM sales WHERE id = ?`).get(req.params.id);
    if (!head) return res.status(404).json({ error: 'not found' });
    const items = get().prepare(
      `SELECT si.*, p.sku, p.name, p.name_lao FROM sale_items si
       JOIN parts p ON p.id = si.part_id WHERE si.sale_id = ?`
    ).all(req.params.id);
    res.json({ ...head, items });
  });

  app.post('/api/sales', (req, res) => {
    const { customer, doc_date, notes, items } = req.body || {};
    if (!doc_date || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'doc_date and items[] required' });
    }
    const db = get();
    const uid = req.user.user_id;
    const tx = db.transaction(() => {
      const stockStmt = db.prepare(`SELECT qty_on_hand FROM v_part_stock WHERE part_id = ?`);
      for (const it of items) {
        const row = stockStmt.get(it.part_id);
        if (!row) throw new Error(`Part ${it.part_id} not found`);
        if (Number(row.qty_on_hand) < Number(it.qty)) {
          throw new Error(`Not enough stock for part_id ${it.part_id}: have ${row.qty_on_hand}, need ${it.qty}`);
        }
      }
      const total = items.reduce((s, i) => s + Number(i.qty) * Number(i.unit_price), 0);
      const info = db.prepare(
        `INSERT INTO sales (customer, doc_date, total, notes, created_by) VALUES (?, ?, ?, ?, ?)`
      ).run(customer || null, doc_date, total, notes || null, uid);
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
        insMov.run(it.part_id, Number(it.qty), Number(it.unit_price), sid, customer || null, uid);
      }
      return sid;
    });
    try {
      res.json({ id: tx() });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  app.delete('/api/sales/:id', adminOnly, (req, res) => {
    const db = get();
    const tx = db.transaction(() => {
      db.prepare(`DELETE FROM stock_movements WHERE ref_table='sales' AND ref_id=?`).run(req.params.id);
      db.prepare(`DELETE FROM sales WHERE id=?`).run(req.params.id);
    });
    try { tx(); res.json({ ok: true }); } catch (e) { res.status(400).json({ error: e.message }); }
  });

  // --- Dashboard summary ---------------------------------------------------
  app.get('/api/summary', (req, res) => {
    const db = get();
    const parts = db.prepare(`SELECT COUNT(*) AS n FROM parts`).get().n;
    const lowStock = db.prepare(
      `SELECT COUNT(*) AS n FROM v_part_stock WHERE qty_on_hand <= min_stock AND min_stock > 0`
    ).get().n;
    const monthStart = new Date().toISOString().slice(0, 7) + '-01';
    const purchasesMtd = db.prepare(`SELECT IFNULL(SUM(total),0) AS s FROM purchases WHERE doc_date >= ?`).get(monthStart).s;
    const salesMtd     = db.prepare(`SELECT IFNULL(SUM(total),0) AS s FROM sales     WHERE doc_date >= ?`).get(monthStart).s;
    res.json({ parts, lowStock, purchasesMtd, salesMtd });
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
