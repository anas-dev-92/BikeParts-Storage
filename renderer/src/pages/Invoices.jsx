import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { kip, payStatus, localDate, customerOption } from '../format.js';
import { printReceipt } from '../receipt.js';
import Combobox from '../components/Combobox.jsx';
import PaymentForm from '../components/PaymentForm.jsx';

export default function Invoices({ user }) {
  const [rows, setRows] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [customerId, setCustomerId] = useState('');
  const [openSales, setOpenSales] = useState([]);   // uninvoiced sales of the chosen customer
  const [picked, setPicked] = useState(new Set());
  const [head, setHead] = useState({ doc_date: localDate(), due_date: '', notes: '' });
  const [err, setErr] = useState('');
  const [openDoc, setOpenDoc] = useState(null);
  const [paying, setPaying] = useState(false);
  const [dueEdit, setDueEdit] = useState('');

  async function load() {
    const [invoiceRows, customerRows] = await Promise.all([
      api.get('/api/invoices'), api.get('/api/customers')
    ]);
    setRows(invoiceRows); setCustomers(customerRows);
  }
  useEffect(() => { load(); }, []);

  useEffect(() => {
    (async () => {
      setPicked(new Set());
      if (!customerId) { setOpenSales([]); return; }
      setOpenSales(await api.get(`/api/sales?customer_id=${customerId}&uninvoiced=1`));
    })();
  }, [customerId]);

  const customerOptions = useMemo(() => customers.map(customerOption), [customers]);

  function toggle(id) {
    const s = new Set(picked);
    s.has(id) ? s.delete(id) : s.add(id);
    setPicked(s);
  }

  const pickedTotal = openSales.filter(s => picked.has(s.id)).reduce((a, s) => a + s.total, 0);

  async function submit(e) {
    e.preventDefault();
    setErr('');
    try {
      const r = await api.post('/api/invoices', {
        customer_id: Number(customerId),
        sale_ids: [...picked],
        doc_date: head.doc_date,
        due_date: head.due_date || null,
        notes: head.notes
      });
      setCustomerId(''); setOpenSales([]); setPicked(new Set());
      setHead({ doc_date: localDate(), due_date: '', notes: '' });
      await load();
      open(r.id);
    } catch (e) { setErr(e.message); }
  }

  async function open(id) {
    const doc = await api.get(`/api/invoices/${id}`);
    setOpenDoc(doc);
    setDueEdit(doc.due_date || '');
    setPaying(false);
  }

  async function saveDue() {
    await api.put(`/api/invoices/${openDoc.id}`, { due_date: dueEdit || null, notes: openDoc.notes });
    open(openDoc.id);
    load();
  }

  async function remove(id) {
    if (!confirm('Delete invoice? Its sales stay, they just become un-invoiced again.')) return;
    await api.del(`/api/invoices/${id}`);
    if (openDoc?.id === id) setOpenDoc(null);
    load();
  }

  async function savePayment(p) {
    await api.post(`/api/invoices/${openDoc.id}/pay`, p);
    setPaying(false);
    open(openDoc.id);
    load();
  }

  return (
    <>
      <h2>Invoices</h2>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Create invoice from sales</h3>
        <form onSubmit={submit}>
          <div className="row">
            <div style={{ flex: 2 }}>
              <label>Customer</label>
              <Combobox options={customerOptions} value={customerId} onChange={setCustomerId}
                placeholder="Type name or phone…" />
            </div>
            <div><label>Invoice date</label>
              <input type="date" value={head.doc_date} onChange={e => setHead({ ...head, doc_date: e.target.value })} required /></div>
            <div><label>Due date</label>
              <input type="date" value={head.due_date} onChange={e => setHead({ ...head, due_date: e.target.value })} /></div>
            <div style={{ flex: 2 }}><label>Notes</label>
              <input value={head.notes} onChange={e => setHead({ ...head, notes: e.target.value })} /></div>
          </div>

          {customerId && (
            openSales.length === 0
              ? <p className="muted" style={{ marginTop: 12 }}>This customer has no un-invoiced sales.</p>
              : (
                <div className="table-wrap">
                  <table style={{ marginTop: 12 }}>
                    <thead><tr><th></th><th>Sale #</th><th>Date</th><th className="right">Total</th><th className="right">Balance</th><th>Status</th></tr></thead>
                    <tbody>
                      {openSales.map(s => {
                        const st = payStatus(s);
                        return (
                          <tr key={s.id} onClick={() => toggle(s.id)} style={{ cursor: 'pointer' }}>
                            <td><input type="checkbox" style={{ width: 'auto' }} checked={picked.has(s.id)} onChange={() => toggle(s.id)} /></td>
                            <td>{s.id}</td>
                            <td>{s.doc_date}</td>
                            <td className="right">{kip(s.total)}</td>
                            <td className="right">{kip(s.balance)}</td>
                            <td><span className={`tag ${st.cls}`}>{st.label}</span></td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr><td colSpan={3} className="right"><b>Selected: {picked.size} sale(s)</b></td>
                        <td className="right"><b>{kip(pickedTotal)}</b></td><td colSpan={2}></td></tr>
                    </tfoot>
                  </table>
                </div>
              )
          )}

          <div style={{ marginTop: 12 }}>
            <button type="submit" disabled={!customerId || picked.size === 0}>Create invoice</button>
          </div>
          {err && <div className="err">{err}</div>}
        </form>
      </div>

      <div className="card">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>#</th><th>Date</th><th>Due</th><th>Customer</th>
                <th className="right">Sales</th><th className="right">Total</th>
                <th className="right">Balance</th><th>Status</th><th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => {
                const st = payStatus(r);
                return (
                  <tr key={r.id}>
                    <td>{r.id}</td>
                    <td>{r.doc_date}</td>
                    <td>{r.due_date || '—'}</td>
                    <td>{r.customer_name}</td>
                    <td className="right">{r.sale_count}</td>
                    <td className="right">{kip(r.total - r.returned)}</td>
                    <td className="right">{Math.abs(r.balance) > 0.001 ? kip(r.balance) : '—'}</td>
                    <td><span className={`tag ${st.cls}`}>{st.label}</span></td>
                    <td className="right" style={{ whiteSpace: 'nowrap' }}>
                      <button className="secondary" onClick={() => open(r.id)}>View</button>
                      {user?.role === 'admin' && <>{' '}<button className="danger" onClick={() => remove(r.id)}>Delete</button></>}
                    </td>
                  </tr>
                );
              })}
              {rows.length === 0 && <tr><td colSpan={9} className="muted">No invoices yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {openDoc && (
        <div className="card">
          <div className="card-head">
            <h3 style={{ marginTop: 0 }}>
              Invoice #{openDoc.id} — {openDoc.customer_name} — {openDoc.doc_date}
              {openDoc.due_date && <span className="muted" style={{ fontWeight: 400 }}> · due {openDoc.due_date}</span>}
            </h3>
            <div className="btn-row">
              {openDoc.balance > 0.001 && (
                <button onClick={() => setPaying(true)}>💰 Record payment</button>
              )}
              <button className="secondary" onClick={() => printReceipt({ kind: 'invoice', doc: openDoc })}>🖨 Print invoice</button>
              <button className="secondary" onClick={() => setOpenDoc(null)}>Close</button>
            </div>
          </div>

          {openDoc.sales.map(s => (
            <div key={s.id} style={{ marginBottom: 12 }}>
              <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>Sale #{s.id} — {s.doc_date}</div>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>SKU</th><th>Part</th><th className="right">Qty</th><th className="right">Unit price</th><th className="right">Line total</th></tr></thead>
                  <tbody>
                    {openDoc.items.filter(i => i.sale_id === s.id).map(i => (
                      <tr key={i.id}>
                        <td>{i.sku}</td>
                        <td>{i.name}{i.name_lao ? <span lang="lo" className="muted"> / {i.name_lao}</span> : ''}</td>
                        <td className="right">{i.qty}</td>
                        <td className="right">{kip(i.unit_price)}</td>
                        <td className="right">{kip(i.qty * i.unit_price)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}

          <table>
            <tfoot>
              <tr><td className="right">Total</td><td className="right" style={{ width: 140 }}><b>{kip(openDoc.total)}</b></td></tr>
              {openDoc.returned > 0 && <tr><td className="right">Returned</td><td className="right">−{kip(openDoc.returned)}</td></tr>}
              <tr><td className="right">Paid</td><td className="right">{kip(openDoc.paid)}</td></tr>
              <tr><td className="right"><b>{openDoc.balance < -0.001 ? 'Refund due' : 'Balance'}</b></td><td className="right"><b>{kip(openDoc.balance)}</b></td></tr>
            </tfoot>
          </table>

          {paying && (
            <PaymentForm initialAmount={openDoc.balance} onSave={savePayment} onCancel={() => setPaying(false)} />
          )}

          {openDoc.balance > 0.001 && (
            <div className="row" style={{ marginTop: 12 }}>
              <div style={{ flex: '0 0 auto' }}>
                <label>Due date</label>
                <input type="date" value={dueEdit} onChange={e => setDueEdit(e.target.value)} />
              </div>
              {dueEdit !== (openDoc.due_date || '') && (
                <div style={{ flex: '0 0 auto', alignSelf: 'end' }}>
                  <button type="button" onClick={saveDue}>Save due date</button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}
