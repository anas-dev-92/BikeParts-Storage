import React, { useState } from 'react';
import { api } from '../api.js';

export default function ChangePassword() {
  const [oldPw, setOldPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirm, setConfirm] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  async function submit(e) {
    e.preventDefault();
    setMsg(''); setErr('');
    if (newPw !== confirm) { setErr('New passwords do not match'); return; }
    try {
      await api.post('/api/auth/change-password', { old_password: oldPw, new_password: newPw });
      setMsg('Password updated.');
      setOldPw(''); setNewPw(''); setConfirm('');
    } catch (e) { setErr(e.message); }
  }

  return (
    <>
      <h2>Change password</h2>
      <div className="card" style={{ maxWidth: 420 }}>
        <form onSubmit={submit}>
          <div style={{ marginBottom: 10 }}>
            <label>Current password</label>
            <input type="password" value={oldPw} onChange={e => setOldPw(e.target.value)} required />
          </div>
          <div style={{ marginBottom: 10 }}>
            <label>New password</label>
            <input type="password" value={newPw} onChange={e => setNewPw(e.target.value)} required />
          </div>
          <div style={{ marginBottom: 10 }}>
            <label>Confirm new password</label>
            <input type="password" value={confirm} onChange={e => setConfirm(e.target.value)} required />
          </div>
          {err && <div className="err">{err}</div>}
          {msg && <div style={{ color: '#166534', fontSize: 12 }}>{msg}</div>}
          <button type="submit" style={{ marginTop: 8 }}>Update password</button>
        </form>
      </div>
    </>
  );
}
