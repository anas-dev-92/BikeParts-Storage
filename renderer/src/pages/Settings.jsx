import React, { useEffect, useState } from 'react';
import { api } from '../api.js';

const FIELDS = [
  { key: 'shop_name', label: 'Shop name (printed on receipts)', placeholder: 'BikeParts Storage' },
  { key: 'shop_phone', label: 'Shop phone', placeholder: '020 …' },
  { key: 'shop_address', label: 'Shop address', placeholder: 'Village, District, Vientiane' },
  { key: 'receipt_footer', label: 'Receipt footer line', placeholder: 'Thank you / ຂອບໃຈ' }
];

export default function Settings() {
  const [form, setForm] = useState({});
  const [msg, setMsg] = useState('');

  useEffect(() => {
    (async () => setForm(await api.get('/api/settings')))();
  }, []);

  async function submit(e) {
    e.preventDefault();
    setMsg('');
    try {
      await api.put('/api/settings', form);
      setMsg('✅ Saved — new receipts will use these details.');
    } catch (e) { setMsg('❌ ' + e.message); }
  }

  return (
    <>
      <h2>Settings</h2>
      <div className="card" style={{ maxWidth: 560 }}>
        <form onSubmit={submit}>
          {FIELDS.map(f => (
            <div key={f.key} style={{ marginBottom: 12 }}>
              <label>{f.label}</label>
              <input value={form[f.key] || ''} placeholder={f.placeholder}
                onChange={e => setForm({ ...form, [f.key]: e.target.value })} />
            </div>
          ))}
          <button type="submit">Save settings</button>
          {msg && <span className="muted" style={{ marginLeft: 10, fontSize: 12 }}>{msg}</span>}
        </form>
      </div>
    </>
  );
}
