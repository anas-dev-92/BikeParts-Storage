import React, { useEffect, useState } from 'react';
import { NavLink, Route, Routes, Navigate, useNavigate } from 'react-router-dom';
import { initApi, api, setToken, getToken } from './api.js';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Parts from './pages/Parts.jsx';
import Movements from './pages/Movements.jsx';
import Purchases from './pages/Purchases.jsx';
import Sales from './pages/Sales.jsx';
import Invoices from './pages/Invoices.jsx';
import Returns from './pages/Returns.jsx';
import Customers from './pages/Customers.jsx';
import Reports from './pages/Reports.jsx';
import Users from './pages/Users.jsx';
import Settings from './pages/Settings.jsx';
import ChangePassword from './pages/ChangePassword.jsx';

export default function App() {
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState(null);

  useEffect(() => {
    (async () => {
      await initApi();
      if (getToken()) {
        try { setUser(await api.get('/api/auth/me')); }
        catch { setToken(''); }
      }
      setReady(true);
    })();
    const onUnauth = () => setUser(null);
    window.addEventListener('bikeparts:unauthorized', onUnauth);
    return () => window.removeEventListener('bikeparts:unauthorized', onUnauth);
  }, []);

  if (!ready) return <div style={{ padding: 24 }}>Loading…</div>;
  if (!user) return <Login onLogin={setUser} />;

  return <Shell user={user} onLogout={() => { setToken(''); setUser(null); }} />;
}

function Shell({ user, onLogout }) {
  const nav = useNavigate();
  async function logout() {
    try { await api.post('/api/auth/logout', {}); } catch { /* ignore */ }
    onLogout();
    nav('/');
  }

  return (
    <div className="layout">
      <nav className="sidebar">
        <h1>BikeParts Storage</h1>
        <NavLink to="/dashboard">Dashboard</NavLink>
        <NavLink to="/parts">Parts</NavLink>
        <NavLink to="/movements">Stock movements</NavLink>
        <NavLink to="/purchases">Purchases (Buy)</NavLink>
        <NavLink to="/sales">Sales (Sell)</NavLink>
        <NavLink to="/invoices">Invoices</NavLink>
        <NavLink to="/returns">Returns</NavLink>
        <NavLink to="/customers">Customers</NavLink>
        <NavLink to="/reports">Reports</NavLink>
        <div style={{ flex: 1 }} />
        {user.role === 'admin' && <NavLink to="/users">Users</NavLink>}
        {user.role === 'admin' && <NavLink to="/settings">Settings</NavLink>}
        <NavLink to="/change-password">Change password</NavLink>
        <div className="userbox" style={{ padding: '10px 16px', fontSize: 12, color: '#9aa3b2' }}>
          <div><b>{user.display_name || user.username}</b></div>
          <div style={{ fontSize: 11 }}>{user.role}</div>
          <button className="secondary" onClick={logout} style={{ marginTop: 8, width: '100%' }}>Sign out</button>
        </div>
      </nav>
      <main className="content">
        <Routes>
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="/dashboard" element={<Dashboard user={user} />} />
          <Route path="/parts" element={<Parts user={user} />} />
          <Route path="/movements" element={<Movements />} />
          <Route path="/purchases" element={<Purchases user={user} />} />
          <Route path="/sales" element={<Sales user={user} />} />
          <Route path="/invoices" element={<Invoices user={user} />} />
          <Route path="/returns" element={<Returns user={user} />} />
          <Route path="/customers" element={<Customers user={user} />} />
          <Route path="/reports" element={<Reports />} />
          {user.role === 'admin' && <Route path="/users" element={<Users currentUser={user} />} />}
          {user.role === 'admin' && <Route path="/settings" element={<Settings />} />}
          <Route path="/change-password" element={<ChangePassword />} />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </main>
    </div>
  );
}
