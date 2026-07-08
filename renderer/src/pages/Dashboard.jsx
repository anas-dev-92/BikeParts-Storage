import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { kip } from '../format.js';

export default function Dashboard({ user }) {
  const [summary, setSummary] = useState(null);
  const [low, setLow] = useState([]);
  const [backupMsg, setBackupMsg] = useState('');
  const [backing, setBacking] = useState(false);

  async function load() {
    setSummary(await api.get('/api/summary'));
    const parts = await api.get('/api/parts');
    setLow(parts.filter(p => p.min_stock > 0 && p.qty_on_hand <= p.min_stock));
  }
  useEffect(() => { load(); }, []);

  async function backup() {
    setBacking(true); setBackupMsg('');
    try {
      const r = await api.post('/api/backup', {});
      setBackupMsg(`✅ Saved ${r.file}`);
      if (window.bikeparts?.openPath && r.dir) window.bikeparts.openPath(r.dir);
    } catch (e) {
      setBackupMsg('❌ ' + e.message);
    } finally {
      setBacking(false);
    }
  }

  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <h2>Dashboard</h2>
        {user?.role === 'admin' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {backupMsg && <span className="muted" style={{ fontSize: 12 }}>{backupMsg}</span>}
            <button className="secondary" onClick={backup} disabled={backing}>{backing ? 'Backing up…' : '💾 Backup now'}</button>
          </div>
        )}
      </div>
      {summary && (
        <div className="kpi">
          <div className="card"><div className="label">Sales today</div><div className="value">{kip(summary.salesToday)}</div></div>
          <div className="card"><div className="label">Sales (MTD)</div><div className="value">{kip(summary.salesMtd)}</div></div>
          <div className="card"><div className="label">Purchases (MTD)</div><div className="value">{kip(summary.purchasesMtd)}</div></div>
          <div className="card"><div className="label">Customers owing</div><div className="value">{kip(summary.outstanding)}</div></div>
          <div className="card"><div className="label">Overdue</div>
            <div className="value" style={summary.overdue > 0 ? { color: '#b91c1c' } : undefined}>{kip(summary.overdue)}</div></div>
          <div className="card"><div className="label">Parts / low stock</div><div className="value">{summary.parts} / {summary.lowStock}</div></div>
        </div>
      )}
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Low stock items</h3>
        {low.length === 0 ? <p className="muted">No parts below minimum.</p> : (
          <table>
            <thead><tr><th>SKU</th><th>Name</th><th className="right">On hand</th><th className="right">Min</th></tr></thead>
            <tbody>
              {low.map(p => (
                <tr key={p.part_id}>
                  <td>{p.sku}</td>
                  <td>{p.name}</td>
                  <td className="right">{p.qty_on_hand}</td>
                  <td className="right">{p.min_stock}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
