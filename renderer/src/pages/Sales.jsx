import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { kip, payStatus, localDate, partOption, customerOption } from '../format.js';
import { printReceipt } from '../receipt.js';
import Combobox from '../components/Combobox.jsx';
import PaymentForm from '../components/PaymentForm.jsx';

const emptyHead = () => ({ customer_id: '', doc_date: localDate(), notes: '', paidFull: true, paid_amount: '', due_date: '' });
const emptyItem = () => ({ part_id: '', qty: 1, unit_price: 0 });

export default function Sales({ user }) {
  const [rows, setRows] = useState([]);
  const [parts, setParts] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [head, setHead] = useState(emptyHead());
  const [items, setItems] = useState([emptyItem()]);
  const [err, setErr] = useState('');
  const [openDoc, setOpenDoc] = useState(null);
  const [paying, setPaying] = useState(false);
  const [dueEdit, setDueEdit] = useState('');

  async function load() {
    const [sales, partRows, customerRows] = await Promise.all([
      api.get('/api/sales'), api.get('/api/parts'), api.get('/api/customers')
    ]);
    setRows(sales); setParts(partRows); setCustomers(customerRows);
  }
  useEffect(() => { load(); }, []);

  function setItem(i, patch) {
    setItems(items.map((it, idx) => idx === i ? { ...it, ...patch } : it));
  }
  function addRow() { setItems([...items, emptyItem()]); }
  function delRow(i) { setItems(items.filter((_, idx) => idx !== i)); }

  const total = items.reduce((s, i) => s + Number(i.qty || 0) * Number(i.unit_price || 0), 0);

  const partOptions = useMemo(() => parts.map(partOption), [parts]);
  const customerOptions = useMemo(() => customers.map(customerOption), [customers]);

  async function createCustomer(name) {
    const r = await api.post('/api/customers', { name });
    setCustomers(await api.get('/api/customers'));
    return r.id;
  }

  async function submit(e) {
    e.preventDefault();
    setErr('');
    if (items.some(i => !i.part_id)) {
      setErr('Every line needs a part — pick one or remove the line with ✕.');
      return;
    }
    try {
      const paid = head.paidFull ? total : Number(head.paid_amount || 0);
      await api.post('/api/sales', {
        customer_id: head.customer_id || null,
        doc_date: head.doc_date,
        due_date: head.paidFull ? null : (head.due_date || null),
        paid_amount: paid,
        notes: head.notes,
        items: items.map(i => ({
          part_id: Number(i.part_id), qty: Number(i.qty), unit_price: Number(i.unit_price)
        }))
      });
      setHead(emptyHead());
      setItems([emptyItem()]);
      load();
    } catch (e) { setErr(e.message); }
  }

  async function open(id) {
    const doc = await api.get(`/api/sales/${id}`);
    setOpenDoc(doc);
    setDueEdit(doc.due_date || '');
    setPaying(false);
  }

  async function saveDue() {
    await api.put(`/api/sales/${openDoc.id}`, { due_date: dueEdit || null, notes: openDoc.notes });
    open(openDoc.id);
    load();
  }
  async function remove(id) {
    if (!confirm('Delete sale (and its payments/returns) and return stock?')) return;
    await api.del(`/api/sales/${id}`);
    if (openDoc?.id === id) setOpenDoc(null);
    load();
  }

  async function savePayment(p) {
    await api.post('/api/payments', { sale_id: openDoc.id, ...p });
    setPaying(false);
    open(openDoc.id);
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
            <div><label>Date</label><input type="date" value={head.doc_date} onChange={e => setHead({ ...head, doc_date: e.target.value })} required /></div>
            <div style={{ flex: 2 }}>
              <label>Customer</label>
              <Combobox
                options={customerOptions}
                value={head.customer_id}
                onChange={v => setHead({ ...head, customer_id: v })}
                placeholder="Type name or phone…"
                onCreate={createCustomer}
                allowEmpty="— walk-in / no customer —"
              />
            </div>
            <div style={{ flex: 2 }}><label>Notes</label><input value={head.notes} onChange={e => setHead({ ...head, notes: e.target.value })} /></div>
          </div>

          <div className="table-wrap">
            <table style={{ marginTop: 12 }}>
              <thead><tr><th style={{ width: '40%' }}>Part</th><th className="right">On hand</th><th className="right">Qty</th><th className="right">Unit price</th><th className="right">Line total</th><th></th></tr></thead>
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
                    <td className="right">{stockOf(it.part_id) ?? ''}</td>
                    <td className="right"><input type="number" step="0.01" min="0.01" value={it.qty} onChange={e => setItem(i, { qty: e.target.value })} /></td>
                    <td className="right"><input type="number" step="0.01" min="0" value={it.unit_price} onChange={e => setItem(i, { unit_price: e.target.value })} /></td>
                    <td className="right">{kip(Number(it.qty || 0) * Number(it.unit_price || 0))}</td>
                    <td className="right"><button type="button" className="secondary" onClick={() => delRow(i)} disabled={items.length === 1}>✕</button></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr><td colSpan={4} className="right"><b>Total</b></td><td className="right"><b>{kip(total)}</b></td><td></td></tr>
              </tfoot>
            </table>
          </div>

          <div className="row" style={{ marginTop: 12 }}>
            <div style={{ flex: '0 0 auto' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 0, cursor: 'pointer' }}>
                <input type="checkbox" style={{ width: 'auto' }} checked={head.paidFull}
                  onChange={e => setHead({ ...head, paidFull: e.target.checked })} />
                Paid in full (cash)
              </label>
            </div>
            {!head.paidFull && (
              <>
                <div><label>Paid now</label>
                  <input type="number" step="any" min="0" value={head.paid_amount}
                    onChange={e => setHead({ ...head, paid_amount: e.target.value })} placeholder="0" /></div>
                <div><label>Due date (rest)</label>
                  <input type="date" value={head.due_date}
                    onChange={e => setHead({ ...head, due_date: e.target.value })} /></div>
                <div style={{ flex: '0 0 auto', alignSelf: 'center' }} className="muted">
                  Owing: <b>{kip(total - Number(head.paid_amount || 0))}</b>
                </div>
              </>
            )}
          </div>

          <div style={{ marginTop: 12 }}>
            <button type="button" className="secondary" onClick={addRow}>+ Add line</button>
            <button type="submit" style={{ marginLeft: 8 }}>Save sale</button>
          </div>
          {err && <div className="err">{err}</div>}
        </form>
      </div>

      <div className="card">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>ID</th><th>Date</th><th>Customer</th>
                <th className="right">Total</th><th className="right">Balance</th>
                <th>Status</th><th>Invoice</th><th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => {
                const st = payStatus(r);
                return (
                  <tr key={r.id}>
                    <td>{r.id}</td>
                    <td>{r.doc_date}</td>
                    <td>{r.customer_name || '—'}</td>
                    <td className="right">{kip(r.total)}</td>
                    <td className="right">{Math.abs(r.balance) > 0.001 ? kip(r.balance) : '—'}</td>
                    <td><span className={`tag ${st.cls}`}>{st.label}</span></td>
                    <td>{r.invoice_id ? `#${r.invoice_id}` : '—'}</td>
                    <td className="right" style={{ whiteSpace: 'nowrap' }}>
                      <button className="secondary" onClick={() => open(r.id)}>View</button>
                      {user?.role === 'admin' && <>{' '}<button className="danger" onClick={() => remove(r.id)}>Delete</button></>}
                    </td>
                  </tr>
                );
              })}
              {rows.length === 0 && <tr><td colSpan={8} className="muted">No sales yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {openDoc && (
        <div className="card">
          <div className="card-head">
            <h3 style={{ marginTop: 0 }}>Sale #{openDoc.id} — {openDoc.customer_name || 'walk-in'} — {openDoc.doc_date}</h3>
            <div className="btn-row">
              {openDoc.balance > 0.001 && (
                <button onClick={() => setPaying(true)}>💰 Record payment</button>
              )}
              <button className="secondary" onClick={() => printReceipt({ kind: 'sale', doc: openDoc })}>🖨 Print receipt</button>
              <button className="secondary" onClick={() => setOpenDoc(null)}>Close</button>
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>SKU</th><th>Part</th><th>Lao name</th><th className="right">Qty</th><th className="right">Returned</th><th className="right">Unit price</th><th className="right">Line total</th></tr></thead>
              <tbody>
                {openDoc.items.map(i => (
                  <tr key={i.id}>
                    <td>{i.sku}</td><td>{i.name}</td><td lang="lo">{i.name_lao}</td>
                    <td className="right">{i.qty}</td>
                    <td className="right">{i.returned_qty > 0 ? i.returned_qty : '—'}</td>
                    <td className="right">{kip(i.unit_price)}</td>
                    <td className="right">{kip(i.qty * i.unit_price)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr><td colSpan={6} className="right">Total</td><td className="right"><b>{kip(openDoc.total)}</b></td></tr>
                {openDoc.returned > 0 && <tr><td colSpan={6} className="right">Returned</td><td className="right">−{kip(openDoc.returned)}</td></tr>}
                <tr><td colSpan={6} className="right">Paid</td><td className="right">{kip(openDoc.paid)}</td></tr>
                <tr><td colSpan={6} className="right"><b>{openDoc.balance < -0.001 ? 'Refund due' : 'Balance'}</b></td><td className="right"><b>{kip(Math.abs(openDoc.balance) > 0.001 ? openDoc.balance : 0)}</b></td></tr>
              </tfoot>
            </table>
          </div>

          {paying && (
            <PaymentForm initialAmount={openDoc.balance} onSave={savePayment} onCancel={() => setPaying(false)} />
          )}

          {openDoc.balance > 0.001 && (
            openDoc.invoice_id
              ? <p className="muted" style={{ marginTop: 12 }}>
                  Due date follows invoice #{openDoc.invoice_id} — edit it on the Invoices page.
                </p>
              : (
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
              )
          )}

          {openDoc.payments.length > 0 && (
            <>
              <h4>Payments</h4>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Date</th><th className="right">Amount</th><th>Note</th><th>By</th></tr></thead>
                  <tbody>
                    {openDoc.payments.map(p => (
                      <tr key={p.id}>
                        <td>{p.pay_date}</td>
                        <td className="right">{kip(p.amount)}</td>
                        <td>{p.note}</td>
                        <td>{p.created_by_user}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}
