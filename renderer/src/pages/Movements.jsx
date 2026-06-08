import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { kip } from '../format.js';

export default function Movements() {
  const [rows, setRows] = useState([]);
  const [parts, setParts] = useState([]);
  const [form, setForm] = useState({ part_id: '', kind: 'IN', qty: '', unit_price: '', note: '' });
  const [err, setErr] = useState('');

  async function load() {
    setRows(await api.get('/api/movements'));
    setParts(await api.get('/api/parts'));
  }
  useEffect(() => { load(); }, []);

  async function submit(e) {
    e.preventDefault();
    setErr('');
    try {
      await api.post('/api/movements', {
        part_id: Number(form.part_id),
        kind: form.kind,
        qty: Number(form.qty),
        unit_price: form.unit_price === '' ? null : Number(form.unit_price),
        note: form.note
      });
      setForm({ part_id: '', kind: 'IN', qty: '', unit_price: '', note: '' });
      load();
    } catch (e) { setErr(e.message); }
  }

  return (
    <>
      <h2>Stock movements</h2>
      <div className="card">
        <form onSubmit={submit}>
          <div className="row">
            <div style={{ flex: 2 }}>
              <label>Part</label>
              <select value={form.part_id} onChange={e => setForm({...form, part_id: e.target.value})} required>
                <option value="">— select —</option>
                {parts.map(p => <option key={p.part_id} value={p.part_id}>{p.sku} — {p.name}{p.name_lao ? ` / ${p.name_lao}` : ''} (on hand: {p.qty_on_hand})</option>)}
              </select>
            </div>
            <div>
              <label>Type</label>
              <select value={form.kind} onChange={e => setForm({...form, kind: e.target.value})}>
                <option value="IN">IN (manual receive)</option>
                <option value="OUT">OUT (manual issue)</option>
                <option value="ADJUST">ADJUST (correction)</option>
              </select>
            </div>
            <div><label>Quantity</label><input type="number" step="0.01" value={form.qty} onChange={e => setForm({...form, qty: e.target.value})} required /></div>
            <div><label>Unit price (optional)</label><input type="number" step="0.01" value={form.unit_price} onChange={e => setForm({...form, unit_price: e.target.value})} /></div>
            <div style={{ flex: 2 }}><label>Note</label><input value={form.note} onChange={e => setForm({...form, note: e.target.value})} /></div>
            <div style={{ flex: 0 }}><button type="submit">Record</button></div>
          </div>
          {err && <div className="err">{err}</div>}
        </form>
      </div>

      <div className="card">
        <table>
          <thead><tr><th>Date</th><th>SKU</th><th>Part</th><th>Lao name</th><th>Type</th><th className="right">Qty</th><th className="right">Unit price</th><th>Ref</th><th>Note</th></tr></thead>
          <tbody>
            {rows.map(m => (
              <tr key={m.id}>
                <td>{m.created_at}</td>
                <td>{m.sku}</td>
                <td>{m.name}</td>
                <td lang="lo">{m.name_lao}</td>
                <td><span className="tag">{m.kind}</span></td>
                <td className="right">{m.qty}</td>
                <td className="right">{m.unit_price == null ? '' : kip(m.unit_price)}</td>
                <td>{m.ref_table ? `${m.ref_table}#${m.ref_id}` : ''}</td>
                <td>{m.note}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={9} className="muted">No movements yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
