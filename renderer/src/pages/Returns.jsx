import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { kip, localDate } from '../format.js';
import Combobox from '../components/Combobox.jsx';

export default function Returns({ user }) {
  const [rows, setRows] = useState([]);
  const [sales, setSales] = useState([]);
  const [saleId, setSaleId] = useState('');
  const [sale, setSale] = useState(null);         // full sale doc with items + returned_qty
  const [retQty, setRetQty] = useState({});       // part_id -> qty to return
  const [head, setHead] = useState({ doc_date: localDate(), notes: '' });
  const [err, setErr] = useState('');
  const [openDoc, setOpenDoc] = useState(null);

  async function load() {
    const [returnRows, saleRows] = await Promise.all([
      api.get('/api/returns'), api.get('/api/sales')
    ]);
    setRows(returnRows); setSales(saleRows);
  }
  useEffect(() => { load(); }, []);

  useEffect(() => {
    (async () => {
      setRetQty({});
      setSale(saleId ? await api.get(`/api/sales/${saleId}`) : null);
    })();
  }, [saleId]);

  const saleOptions = useMemo(() => sales.map(s => ({
    value: s.id,
    label: `Sale #${s.id} — ${s.doc_date} — ${s.customer_name || 'walk-in'}`,
    hint: kip(s.total)
  })), [sales]);

  // Group the sale's items by part in one pass (server validates per part too).
  const lines = useMemo(() => {
    if (!sale) return [];
    const byPart = new Map();
    for (const it of sale.items) {
      const l = byPart.get(it.part_id) ||
        { part_id: it.part_id, sku: it.sku, name: it.name, name_lao: it.name_lao,
          sold: 0, amount: 0, returned: it.returned_qty };
      l.sold += it.qty;
      l.amount += it.qty * it.unit_price;
      byPart.set(it.part_id, l);
    }
    return [...byPart.values()].map(l => ({
      ...l, price: l.amount / l.sold, remaining: l.sold - l.returned
    }));
  }, [sale]);

  const total = lines.reduce((a, l) => a + Number(retQty[l.part_id] || 0) * l.price, 0);

  async function submit(e) {
    e.preventDefault();
    setErr('');
    try {
      const items = lines
        .filter(l => Number(retQty[l.part_id] || 0) > 0)
        .map(l => ({ part_id: l.part_id, qty: Number(retQty[l.part_id]) }));
      await api.post('/api/returns', { sale_id: Number(saleId), ...head, items });
      setSaleId(''); setSale(null); setRetQty({});
      setHead({ doc_date: localDate(), notes: '' });
      load();
    } catch (e) { setErr(e.message); }
  }

  async function open(id) { setOpenDoc(await api.get(`/api/returns/${id}`)); }
  async function remove(id) {
    if (!confirm('Delete return? Stock and customer balance go back to before it.')) return;
    await api.del(`/api/returns/${id}`);
    if (openDoc?.id === id) setOpenDoc(null);
    load();
  }

  function fillAll() {
    const q = {};
    for (const l of lines) if (l.remaining > 0) q[l.part_id] = l.remaining;
    setRetQty(q);
  }

  return (
    <>
      <h2>Returns</h2>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>New return</h3>
        <form onSubmit={submit}>
          <div className="row">
            <div style={{ flex: 2 }}>
              <label>Original sale</label>
              <Combobox options={saleOptions} value={saleId} onChange={setSaleId}
                placeholder="Type sale #, date or customer…" />
            </div>
            <div><label>Return date</label>
              <input type="date" value={head.doc_date} onChange={e => setHead({ ...head, doc_date: e.target.value })} required /></div>
            <div style={{ flex: 2 }}><label>Reason / notes</label>
              <input value={head.notes} onChange={e => setHead({ ...head, notes: e.target.value })} /></div>
          </div>

          {sale && (
            <>
              <div className="table-wrap">
                <table style={{ marginTop: 12 }}>
                  <thead>
                    <tr>
                      <th>SKU</th><th>Part</th>
                      <th className="right">Sold</th><th className="right">Already returned</th>
                      <th className="right">Return now</th><th className="right">Unit price</th><th className="right">Refund</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map(l => (
                      <tr key={l.part_id}>
                        <td>{l.sku}</td>
                        <td>{l.name}{l.name_lao ? <span lang="lo" className="muted"> / {l.name_lao}</span> : ''}</td>
                        <td className="right">{l.sold}</td>
                        <td className="right">{l.returned > 0 ? l.returned : '—'}</td>
                        <td className="right" style={{ width: 110 }}>
                          <input type="number" min="0" max={l.remaining} step="0.01"
                            value={retQty[l.part_id] ?? ''}
                            onChange={e => setRetQty({ ...retQty, [l.part_id]: e.target.value })}
                            disabled={l.remaining <= 0}
                            placeholder={l.remaining <= 0 ? 'all returned' : `max ${l.remaining}`} />
                        </td>
                        <td className="right">{kip(l.price)}</td>
                        <td className="right">{kip(Number(retQty[l.part_id] || 0) * l.price)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr><td colSpan={6} className="right"><b>Refund total</b></td><td className="right"><b>{kip(total)}</b></td></tr>
                  </tfoot>
                </table>
              </div>
              <div style={{ marginTop: 12 }}>
                <button type="button" className="secondary" onClick={fillAll}>Return everything left</button>
                <button type="submit" style={{ marginLeft: 8 }} disabled={total <= 0}>Save return</button>
              </div>
            </>
          )}
          {err && <div className="err">{err}</div>}
        </form>
      </div>

      <div className="card">
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>#</th><th>Date</th><th>Sale</th><th>Customer</th><th className="right">Refund</th><th>Notes</th><th></th></tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.id}>
                  <td>{r.id}</td>
                  <td>{r.doc_date}</td>
                  <td>#{r.sale_id} ({r.sale_date})</td>
                  <td>{r.customer_name || '—'}</td>
                  <td className="right">{kip(r.total)}</td>
                  <td>{r.notes}</td>
                  <td className="right" style={{ whiteSpace: 'nowrap' }}>
                    <button className="secondary" onClick={() => open(r.id)}>View</button>
                    {user?.role === 'admin' && <>{' '}<button className="danger" onClick={() => remove(r.id)}>Delete</button></>}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={7} className="muted">No returns yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {openDoc && (
        <div className="card">
          <div className="card-head">
            <h3 style={{ marginTop: 0 }}>Return #{openDoc.id} — sale #{openDoc.sale_id} — {openDoc.customer_name || 'walk-in'} — {openDoc.doc_date}</h3>
            <button className="secondary" onClick={() => setOpenDoc(null)}>Close</button>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>SKU</th><th>Part</th><th className="right">Qty</th><th className="right">Unit price</th><th className="right">Refund</th></tr></thead>
              <tbody>
                {openDoc.items.map(i => (
                  <tr key={i.id}>
                    <td>{i.sku}</td>
                    <td>{i.name}{i.name_lao ? <span lang="lo" className="muted"> / {i.name_lao}</span> : ''}</td>
                    <td className="right">{i.qty}</td>
                    <td className="right">{kip(i.unit_price)}</td>
                    <td className="right">{kip(i.qty * i.unit_price)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><td colSpan={4} className="right"><b>Total refund</b></td><td className="right"><b>{kip(openDoc.total)}</b></td></tr></tfoot>
            </table>
          </div>
          {openDoc.notes && <p className="muted">Note: {openDoc.notes}</p>}
        </div>
      )}
    </>
  );
}
