import React, { useEffect, useState } from 'react';
import { api } from '../api.js';

const blank = { username: '', display_name: '', password: '', role: 'staff' };

export default function Users({ currentUser }) {
  const [rows, setRows] = useState([]);
  const [form, setForm] = useState(blank);
  const [editingId, setEditingId] = useState(null);
  const [resetPw, setResetPw] = useState({});
  const [err, setErr] = useState('');

  async function load() { setRows(await api.get('/api/users')); }
  useEffect(() => { load(); }, []);

  async function submit(e) {
    e.preventDefault();
    setErr('');
    try {
      if (editingId) {
        const payload = { display_name: form.display_name, role: form.role };
        if (form.password) payload.password = form.password;
        await api.put(`/api/users/${editingId}`, payload);
      } else {
        await api.post('/api/users', form);
      }
      setForm(blank); setEditingId(null); load();
    } catch (e) { setErr(e.message); }
  }

  function edit(u) {
    setEditingId(u.id);
    setForm({ username: u.username, display_name: u.display_name || '', password: '', role: u.role });
  }

  async function toggleActive(u) {
    await api.put(`/api/users/${u.id}`, { active: !u.active });
    load();
  }

  async function remove(id) {
    if (!confirm('Delete this user?')) return;
    try { await api.del(`/api/users/${id}`); load(); }
    catch (e) { alert(e.message); }
  }

  return (
    <>
      <h2>Users</h2>
      <div className="card">
        <form onSubmit={submit}>
          <div className="row">
            <div>
              <label>Username</label>
              <input value={form.username} onChange={e => setForm({...form, username: e.target.value})}
                     required disabled={!!editingId} />
            </div>
            <div style={{ flex: 2 }}>
              <label>Display name</label>
              <input value={form.display_name} onChange={e => setForm({...form, display_name: e.target.value})} />
            </div>
            <div>
              <label>{editingId ? 'New password (leave blank to keep)' : 'Password'}</label>
              <input type="password" value={form.password}
                     onChange={e => setForm({...form, password: e.target.value})}
                     required={!editingId} />
            </div>
            <div>
              <label>Role</label>
              <select value={form.role} onChange={e => setForm({...form, role: e.target.value})}>
                <option value="staff">staff</option>
                <option value="admin">admin</option>
              </select>
            </div>
            <div style={{ flex: 0 }}>
              <button type="submit">{editingId ? 'Update' : 'Add user'}</button>
              {editingId && <button type="button" className="secondary"
                              onClick={() => { setEditingId(null); setForm(blank); }}
                              style={{ marginLeft: 8 }}>Cancel</button>}
            </div>
          </div>
          {err && <div className="err">{err}</div>}
        </form>
      </div>

      <div className="card">
        <table>
          <thead><tr><th>Username</th><th>Display name</th><th>Role</th><th>Active</th><th>Created</th><th></th></tr></thead>
          <tbody>
            {rows.map(u => (
              <tr key={u.id}>
                <td>{u.username}{u.id === currentUser.user_id && <span className="muted"> (you)</span>}</td>
                <td>{u.display_name}</td>
                <td><span className="tag">{u.role}</span></td>
                <td>
                  <span className={`tag ${u.active ? 'ok' : 'low'}`}>{u.active ? 'active' : 'disabled'}</span>
                </td>
                <td>{u.created_at}</td>
                <td className="right">
                  <button className="secondary" onClick={() => edit(u)}>Edit</button>{' '}
                  <button className="secondary" onClick={() => toggleActive(u)}>
                    {u.active ? 'Disable' : 'Enable'}
                  </button>{' '}
                  <button className="danger" onClick={() => remove(u.id)} disabled={u.id === currentUser.user_id}>
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
