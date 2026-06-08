import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { kip } from '../format.js';
import { printReceipt } from '../receipt.js';

const today = () => new Date().toISOString().slice(0, 10);

export default function Sales({ user }) {
  const [rows, setRows] = useState([]);
  const [parts, setParts] = useState([]);
  const [head, setHead] = useState({ customer: '', doc_date: today(), notes: '' });
  const [items, setItems] = useState([{ part_id: '', qty: 1, unit_price: 0 }]);
  const [err, setErr] = useState('');
  const [openId, setOpenId] = useState(null);
  const [openDoc, setOpenDoc] = useState(null);

  async function load() {
    setRows(await api.get('/api/sales'));
    setParts(await api.get('/api/parts'));
  }
  useEffect(() => { load(); }, []);

  function setItem(i, patch) {
    setItems(items.map((it, idx) => idx === i ? { ...it, ...patch } : it));
  }
  function addRow() { setItems([...items, { part_id: '', qty: 1, unit_price: 0 }]); }
  function delRow(i) { setItems(items.filter((_, idx) => idx !== i)); }

  const total = items.reduce((s, i) => s + Number(i.qty || 0) * Number(i.unit_price || 0), 0);

  async function submit(e) {
    e.preventDefault();
    setErr('');
    try {
      await api.post('/api/sales', {
        ...head,
        items: items.filter(i => i.part_id).map(i => ({
          part_id: Number(i.part_id), qty: Number(i.qty), unit_price: Number(i.unit_price)
        }))
      });
      setHead({ customer: '', doc_date: today(), notes: '' });
      setItems([{ part_id: '', qty: 1, unit_price: 0 }]);
      load();
    } catch (e) { setErr(e.message); }
  }

  async function open(id) {
    setOpenId(id);
    setOpenDoc(await api.get(`/api/sales/${id}`));
  }
  async function remove(id) {
    if (!confirm('Delete sale and return stock?')) return;
    await api.del(`/api/sales/${id}`);
    if (openId === id) { setOpenId(null); setOpenDoc(null); }
    load();
  }

  function stockOf(partId) {
    const p = parts.find(p => p.part_id === Number(partId));
    return p ? p.qty_on_hand : null;
  }

  return (
    <>
      <h2>Sales (Sell)</h2>

      <div className="card">
        <form onSubmit={submit}>
          <div className="row">
            <div><label>Date</label><input type="date" value={head.doc_date} onChange={e => setHead({...head, doc_date: e.target.value})} required /></div>
            <div style={{ flex: 2 }}><label>Customer</label><input value={head.customer} onChange={e => setHead({...head, customer: e.target.value})} /></div>
            <div style={{ flex: 2 }}><label>Notes</label><input value={head.notes} onChange={e => setHead({...head, notes: e.target.value})} /></div>
          </div>

          <table style={{ marginTop: 12 }}>
            <thead><tr><th>Part</th><th className="right">On hand</th><th className="right">Qty</th><th className="right">Unit price</th><th className="right">Line total</th><th></th></tr></thead>
            <tbody>
              {items.map((it, i) => (
                <tr key={i}>
                  <td>
                    <select value={it.part_id} onChange={e => setItem(i, { part_id: e.target.value })} required>
                      <option value="">— select part —</option>
                      {parts.map(p => <option key={p.part_id} value={p.part_id}>{p.sku} — {p.name}{p.name_lao ? ` / ${p.name_lao}` : ''}</option>)}
                    </select>
                  </td>
                  <td className="right">{stockOf(it.part_id) ?? ''}</td>
                  <td className="right"><input type="number" step="0.01" value={it.qty} onChange={e => setItem(i, { qty: e.target.value })} /></td>
                  <td className="right"><input type="number" step="0.01" value={it.unit_price} onChange={e => setItem(i, { unit_price: e.target.value })} /></td>
                  <td className="right">{kip(Number(it.qty || 0) * Number(it.unit_price || 0))}</td>
                  <td className="right"><button type="button" className="secondary" onClick={() => delRow(i)} disabled={items.length === 1}>x</button></td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr><td colSpan={4} className="right"><b>Total</b></td><td className="right"><b>{kip(total)}</b></td><td></td></tr>
            </tfoot>
          </table>

          <div style={{ marginTop: 8 }}>
            <button type="button" className="secondary" onClick={addRow}>+ Add line</button>
            <button type="submit" style={{ marginLeft: 8 }}>Save sale</button>
          </div>
          {err && <div className="err">{err}</div>}
        </form>
      </div>

      <div className="card">
        <table>
          <thead><tr><th>ID</th><th>Date</th><th>Customer</th><th className="right">Total</th><th>Notes</th><th></th></tr></thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.id}>
                <td>{r.id}</td>
                <td>{r.doc_date}</td>
                <td>{r.customer}</td>
                <td className="right">{kip(r.total)}</td>
                <td>{r.notes}</td>
                <td className="right">
                  <button className="secondary" onClick={() => open(r.id)}>View</button>
                  {user?.role === 'admin' && <>{' '}<button className="danger" onClick={() => remove(r.id)}>Delete</button></>}
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={6} className="muted">No sales yet.</td></tr>}
          </tbody>
        </table>
      </div>

      {openDoc && (
        <div className="card">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <h3 style={{ marginTop: 0 }}>Sale #{openDoc.id} — {openDoc.customer} — {openDoc.doc_date}</h3>
            <button className="secondary" onClick={() => printReceipt({ kind: 'sale', doc: openDoc })}>🖨 Print receipt</button>
          </div>
          <table>
            <thead><tr><th>SKU</th><th>Part</th><th>Lao name</th><th className="right">Qty</th><th className="right">Unit price</th><th className="right">Line total</th></tr></thead>
            <tbody>
              {openDoc.items.map(i => (
                <tr key={i.id}>
                  <td>{i.sku}</td><td>{i.name}</td><td lang="lo">{i.name_lao}</td>
                  <td className="right">{i.qty}</td>
                  <td className="right">{kip(i.unit_price)}</td>
                  <td className="right">{kip(i.qty * i.unit_price)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
