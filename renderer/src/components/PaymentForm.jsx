import React, { useState } from 'react';
import { localDate } from '../format.js';

// Inline "record a payment" form used on the Sales, Invoices and Customers pages.
// onSave: async ({ amount, pay_date, note }) — should throw on server rejection.
export default function PaymentForm({ label = 'Amount', initialAmount, onSave, onCancel }) {
  const [amount, setAmount] = useState(initialAmount ?? '');
  const [payDate, setPayDate] = useState(localDate());
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function submit(e) {
    e.preventDefault();
    setErr(''); setBusy(true);
    try {
      await onSave({ amount: Number(amount), pay_date: payDate, note });
    } catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} className="row" style={{ marginTop: 12 }}>
      <div><label>{label}</label>
        <input type="number" step="any" min="0.01" value={amount}
          onChange={e => setAmount(e.target.value)} required autoFocus /></div>
      <div><label>Date</label>
        <input type="date" value={payDate} onChange={e => setPayDate(e.target.value)} required /></div>
      <div style={{ flex: 2 }}><label>Note</label>
        <input value={note} onChange={e => setNote(e.target.value)} /></div>
      <div style={{ flex: '0 0 auto' }}>
        <button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save payment'}</button>{' '}
        <button type="button" className="secondary" onClick={onCancel}>Cancel</button>
      </div>
      {err && <div className="err" style={{ flexBasis: '100%' }}>{err}</div>}
    </form>
  );
}
