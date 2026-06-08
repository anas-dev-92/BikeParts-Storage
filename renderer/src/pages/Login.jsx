import React, { useState } from 'react';
import { api, setToken } from '../api.js';

export default function Login({ onLogin }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setErr(''); setBusy(true);
    try {
      const r = await api.post('/api/auth/login', { username, password });
      setToken(r.token);
      onLogin(r.user);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      height: '100vh', background: '#1d2330'
    }}>
      <form onSubmit={submit} className="card" style={{ width: 340 }}>
        <h2 style={{ marginTop: 0, marginBottom: 4 }}>BikeParts Storage</h2>
        <p className="muted" style={{ marginTop: 0 }}>Sign in to continue</p>
        <div style={{ marginBottom: 10 }}>
          <label>Username</label>
          <input value={username} onChange={e => setUsername(e.target.value)} autoFocus required />
        </div>
        <div style={{ marginBottom: 10 }}>
          <label>Password</label>
          <input type="password" value={password} onChange={e => setPassword(e.target.value)} required />
        </div>
        {err && <div className="err" style={{ marginBottom: 8 }}>{err}</div>}
        <button type="submit" disabled={busy} style={{ width: '100%' }}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <p className="muted" style={{ fontSize: 11, marginTop: 12, marginBottom: 0 }}>
          First-time login: <b>admin</b> / <b>admin</b> — change it from Users after signing in.
        </p>
      </form>
    </div>
  );
}
