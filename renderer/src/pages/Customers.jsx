import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { kip, payStatus } from '../format.js';
import PaymentForm from '../components/PaymentForm.jsx';

const empty = { name: '', phone: '', notes: '' };

export default function Customers({ user }) {
  const [rows, setRows] = useState([]);
  const [q, setQ] = useState('');
  const [form, setForm] = useState(empty);
  const [editId, setEditId] = useState(null);
  const [err, setErr] = useState('');
  const [detail, setDetail] = useState(null);
  const [payFor, setPayFor] = useState(null); // { saleId, balance } while paying

  async function load() {
    setRows(await api.get('/api/customers' + (q ? `?q=${encodeURIComponent(q)}` : '')));
  }
  // guard against out-of-order responses while typing in the search box
  useEffect(() => {
    let stale = false;
    api.get('/api/customers' + (q ? `?q=${encodeURIComponent(q)}` : ''))
      .then(r => { if (!stale) setRows(r); })
      .catch(() => {});
    return () => { stale = true; };
  }, [q]);

  async function openDetail(id) {
    setDetail(await api.get(`/api/customers/${id}`));
    setPayFor(null);
  }

  async function submit(e) {
    e.preventDefault();
    setErr('');
    try {
      if (editId) await api.put(`/api/customers/${editId}`, form);
      else await api.post('/api/customers', form);
      setForm(empty); setEditId(null);
      load();
      if (detail && editId === detail.id) openDetail(editId);
    } catch (e) { setErr(e.message); }
  }

  function edit(c) {
    setEditId(c.id);
    setForm({ name: c.name, phone: c.phone || '', notes: c.notes || '' });
  }

  async function remove(id) {
    if (!confirm('Delete this customer?')) return;
    try {
      await api.del(`/api/customers/${id}`);
      if (detail?.id === id) setDetail(null);
      load();
    } catch (e) { alert(e.message); }
  }

  async function savePayment(p) {
    await api.post('/api/payments', { sale_id: payFor.saleId, ...p });
    setPayFor(null);
    openDetail(detail.id);
    load();
  }

  return (
    <>
      <h2>Customers</h2>

      <div className="card">
        <form onSubmit={submit}>
          <div className="row">
            <div style={{ flex: 2 }}>
              <label>Name</label>
              <input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} required />
            </div>
            <div>
              <label>Phone</label>
              <input value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} placeholder="020 …" />
            </div>
            <div style={{ flex: 2 }}>
              <label>Notes</label>
              <input value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} />
            </div>
            <div style={{ flex: '0 0 auto', minWidth: 0 }}>
              <button type="submit">{editId ? 'Save changes' : '+ Add customer'}</button>
              {editId && (
                <button type="button" className="secondary" style={{ marginLeft: 6 }}
                  onClick={() => { setEditId(null); setForm(empty); }}>Cancel</button>
              )}
            </div>
          </div>
          {err && <div className="err">{err}</div>}
        </form>
      </div>

      <div className="card">
        <div className="row" style={{ marginBottom: 10 }}>
          <div style={{ maxWidth: 320 }}>
            <input placeholder="Search name or phone…" value={q} onChange={e => setQ(e.target.value)} />
          </div>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Name</th><th>Phone</th>
                <th className="right">Sales</th>
                <th className="right">Total bought</th>
                <th className="right">Owing</th>
                <th className="right">Credit</th>
                <th className="right">Overdue</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map(c => (
                <tr key={c.id}>
                  <td>{c.name}</td>
                  <td>{c.phone}</td>
                  <td className="right">{c.sale_count}</td>
                  <td className="right">{kip(c.total_sales - c.returned)}</td>
                  <td className="right">{c.owing > 0.001 ? kip(c.owing) : '—'}</td>
                  <td className="right">{c.credit > 0.001 ? <span className="tag refund">{kip(c.credit)}</span> : '—'}</td>
                  <td className="right">{c.overdue > 0.001 ? <span className="tag low">{kip(c.overdue)}</span> : '—'}</td>
                  <td className="right" style={{ whiteSpace: 'nowrap' }}>
                    <button className="secondary" onClick={() => openDetail(c.id)}>View</button>{' '}
                    <button className="secondary" onClick={() => edit(c)}>Edit</button>
                    {user?.role === 'admin' && <>{' '}<button className="danger" onClick={() => remove(c.id)}>Delete</button></>}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={8} className="muted">No customers yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {detail && (
        <div className="card">
          <div className="card-head">
            <h3 style={{ marginTop: 0 }}>
              {detail.name} {detail.phone && <span className="muted" style={{ fontWeight: 400 }}>· {detail.phone}</span>}
            </h3>
            <button className="secondary" onClick={() => setDetail(null)}>Close</button>
          </div>

          <h4>Sales</h4>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>#</th><th>Date</th><th>Due</th>
                  <th className="right">Total</th><th className="right">Returned</th>
                  <th className="right">Paid</th><th className="right">Balance</th>
                  <th>Status</th><th></th>
                </tr>
              </thead>
              <tbody>
                {detail.sales.map(s => {
                  const st = payStatus(s);
                  return (
                    <tr key={s.id}>
                      <td>{s.id}</td>
                      <td>{s.doc_date}</td>
                      <td>{s.eff_due_date || '—'}</td>
                      <td className="right">{kip(s.total)}</td>
                      <td className="right">{s.returned > 0 ? kip(s.returned) : '—'}</td>
                      <td className="right">{kip(s.paid)}</td>
                      <td className="right">{kip(s.balance)}</td>
                      <td><span className={`tag ${st.cls}`}>{st.label}</span></td>
                      <td className="right">
                        {s.balance > 0.001 && (
                          <button className="secondary" onClick={() => setPayFor({ saleId: s.id, balance: s.balance })}>
                            Record payment
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {detail.sales.length === 0 && <tr><td colSpan={9} className="muted">No sales for this customer.</td></tr>}
              </tbody>
            </table>
          </div>

          {payFor && (
            <PaymentForm label={`Payment for sale #${payFor.saleId}`} initialAmount={payFor.balance}
              onSave={savePayment} onCancel={() => setPayFor(null)} />
          )}

          {detail.payments.length > 0 && (
            <>
              <h4>Payment history</h4>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Date</th><th>Sale</th><th className="right">Amount</th><th>Note</th><th>By</th></tr></thead>
                  <tbody>
                    {detail.payments.map(p => (
                      <tr key={p.id}>
                        <td>{p.pay_date}</td>
                        <td>#{p.sale_id}</td>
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
