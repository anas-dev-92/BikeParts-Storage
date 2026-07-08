import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { kip, localDate, partOption } from '../format.js';
import { printReceipt } from '../receipt.js';
import Combobox from '../components/Combobox.jsx';

const emptyItem = () => ({ part_id: '', qty: 1, unit_cost: 0 });

export default function Purchases({ user }) {
  const [rows, setRows] = useState([]);
  const [parts, setParts] = useState([]);
  const [head, setHead] = useState({ supplier: '', doc_date: localDate(), notes: '' });
  const [items, setItems] = useState([emptyItem()]);
  const [err, setErr] = useState('');
  const [openId, setOpenId] = useState(null);
  const [openDoc, setOpenDoc] = useState(null);

  async function load() {
    const [purchaseRows, partRows] = await Promise.all([
      api.get('/api/purchases'), api.get('/api/parts')
    ]);
    setRows(purchaseRows); setParts(partRows);
  }
  useEffect(() => { load(); }, []);

  const partOptions = useMemo(() => parts.map(partOption), [parts]);

  function setItem(i, patch) {
    setItems(items.map((it, idx) => idx === i ? { ...it, ...patch } : it));
  }
  function addRow() { setItems([...items, emptyItem()]); }
  function delRow(i) { setItems(items.filter((_, idx) => idx !== i)); }

  const total = items.reduce((s, i) => s + Number(i.qty || 0) * Number(i.unit_cost || 0), 0);

  async function submit(e) {
    e.preventDefault();
    setErr('');
    if (items.some(i => !i.part_id)) {
      setErr('Every line needs a part — pick one or remove the line with ✕.');
      return;
    }
    try {
      await api.post('/api/purchases', {
        ...head,
        items: items.map(i => ({
          part_id: Number(i.part_id), qty: Number(i.qty), unit_cost: Number(i.unit_cost)
        }))
      });
      setHead({ supplier: '', doc_date: localDate(), notes: '' });
      setItems([emptyItem()]);
      load();
    } catch (e) { setErr(e.message); }
  }

  async function open(id) {
    setOpenId(id);
    setOpenDoc(await api.get(`/api/purchases/${id}`));
  }
  async function remove(id) {
    if (!confirm('Delete purchase and reverse its stock-in?')) return;
    await api.del(`/api/purchases/${id}`);
    if (openId === id) { setOpenId(null); setOpenDoc(null); }
    load();
  }

  return (
    <>
      <h2>Purchases (Buy)</h2>

      <div className="card">
        <form onSubmit={submit}>
          <div className="row">
            <div><label>Date</label><input type="date" value={head.doc_date} onChange={e => setHead({...head, doc_date: e.target.value})} required /></div>
            <div style={{ flex: 2 }}><label>Supplier</label><input value={head.supplier} onChange={e => setHead({...head, supplier: e.target.value})} /></div>
            <div style={{ flex: 2 }}><label>Notes</label><input value={head.notes} onChange={e => setHead({...head, notes: e.target.value})} /></div>
          </div>

          <div className="table-wrap">
            <table style={{ marginTop: 12 }}>
              <thead><tr><th style={{ width: '45%' }}>Part</th><th className="right">Qty</th><th className="right">Unit cost</th><th className="right">Line total</th><th></th></tr></thead>
              <tbody>
                {items.map((it, i) => (
                  <tr key={i}>
                    <td>
                      <Combobox
                        options={partOptions}
                        value={it.part_id}
                        onChange={v => setItem(i, { part_id: v })}
                        placeholder="Type SKU or name…"
                        required
                      />
                    </td>
                    <td className="right"><input type="number" step="0.01" min="0.01" value={it.qty} onChange={e => setItem(i, { qty: e.target.value })} /></td>
                    <td className="right"><input type="number" step="0.01" min="0" value={it.unit_cost} onChange={e => setItem(i, { unit_cost: e.target.value })} /></td>
                    <td className="right">{kip(Number(it.qty || 0) * Number(it.unit_cost || 0))}</td>
                    <td className="right"><button type="button" className="secondary" onClick={() => delRow(i)} disabled={items.length === 1}>✕</button></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr><td colSpan={3} className="right"><b>Total</b></td><td className="right"><b>{kip(total)}</b></td><td></td></tr>
              </tfoot>
            </table>
          </div>

          <div style={{ marginTop: 8 }}>
            <button type="button" className="secondary" onClick={addRow}>+ Add line</button>
            <button type="submit" style={{ marginLeft: 8 }}>Save purchase</button>
          </div>
          {err && <div className="err">{err}</div>}
        </form>
      </div>

      <div className="card">
        <div className="table-wrap">
        <table>
          <thead><tr><th>ID</th><th>Date</th><th>Supplier</th><th className="right">Total</th><th>Notes</th><th></th></tr></thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.id}>
                <td>{r.id}</td>
                <td>{r.doc_date}</td>
                <td>{r.supplier}</td>
                <td className="right">{kip(r.total)}</td>
                <td>{r.notes}</td>
                <td className="right">
                  <button className="secondary" onClick={() => open(r.id)}>View</button>
                  {user?.role === 'admin' && <>{' '}<button className="danger" onClick={() => remove(r.id)}>Delete</button></>}
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={6} className="muted">No purchases yet.</td></tr>}
          </tbody>
        </table>
        </div>
      </div>

      {openDoc && (
        <div className="card">
          <div className="card-head">
            <h3 style={{ marginTop: 0 }}>Purchase #{openDoc.id} — {openDoc.supplier} — {openDoc.doc_date}</h3>
            <div className="btn-row">
              <button className="secondary" onClick={() => printReceipt({ kind: 'purchase', doc: openDoc })}>🖨 Print</button>
              <button className="secondary" onClick={() => { setOpenId(null); setOpenDoc(null); }}>Close</button>
            </div>
          </div>
          <div className="table-wrap">
          <table>
            <thead><tr><th>SKU</th><th>Part</th><th>Lao name</th><th className="right">Qty</th><th className="right">Unit cost</th><th className="right">Line total</th></tr></thead>
            <tbody>
              {openDoc.items.map(i => (
                <tr key={i.id}>
                  <td>{i.sku}</td><td>{i.name}</td><td lang="lo">{i.name_lao}</td>
                  <td className="right">{i.qty}</td>
                  <td className="right">{kip(i.unit_cost)}</td>
                  <td className="right">{kip(i.qty * i.unit_cost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>
      )}
    </>
  );
}
