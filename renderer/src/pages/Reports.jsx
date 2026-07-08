import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { kip, localDate } from '../format.js';

const monthStart = () => localDate().slice(0, 7) + '-01';
const yearStart = () => localDate().slice(0, 4) + '-01-01';

function exportCsv(filename, header, rows) {
  const escape = (v) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [header, ...rows].map(r => r.map(escape).join(',')).join('\r\n');
  // ﻿ BOM so Excel opens Lao text correctly
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

export default function Reports() {
  const [tab, setTab] = useState('daily');
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(localDate());
  const [rows, setRows] = useState([]);

  // one effect drives all reloads; React batches switchTab's three setStates
  // into a single run, and a stale flag keeps out-of-order responses away
  useEffect(() => {
    let stale = false;
    api.get(`/api/reports/${tab}?from=${from}&to=${to}`)
      .then(r => { if (!stale) setRows(r); })
      .catch(() => {});
    return () => { stale = true; };
  }, [tab, from, to]);

  function switchTab(t) {
    setTab(t);
    // sensible default range per tab
    if (t === 'monthly') { setFrom(yearStart()); setTo(localDate()); }
    else { setFrom(monthStart()); setTo(localDate()); }
  }

  const isParts = tab === 'parts';
  const sum = (k) => rows.reduce((a, r) => a + Number(r[k] || 0), 0);

  function doExport() {
    if (isParts) {
      exportCsv(`parts-report-${from}-to-${to}.csv`,
        ['SKU', 'Name', 'Lao name', 'Qty sold', 'Revenue', 'Qty returned', 'Refunded', 'Net qty', 'Net revenue'],
        rows.map(r => [r.sku, r.name, r.name_lao, r.qty_sold, r.revenue, r.qty_returned, r.refunded, r.net_qty, r.net_revenue]));
    } else {
      exportCsv(`sales-${tab}-${from}-to-${to}.csv`,
        [tab === 'daily' ? 'Date' : 'Month', 'Orders', 'Sales', 'Returns', 'Net'],
        rows.map(r => [r.period, r.orders, r.sales, r.returns, r.net]));
    }
  }

  return (
    <>
      <h2>Reports</h2>

      <div className="card">
        <div className="tabs">
          <button type="button" className={tab === 'daily' ? 'tab active' : 'tab'} onClick={() => switchTab('daily')}>Daily sales</button>
          <button type="button" className={tab === 'monthly' ? 'tab active' : 'tab'} onClick={() => switchTab('monthly')}>Monthly sales</button>
          <button type="button" className={tab === 'parts' ? 'tab active' : 'tab'} onClick={() => switchTab('parts')}>By part</button>
        </div>

        <div className="row" style={{ marginTop: 12 }}>
          <div><label>From</label><input type="date" value={from} onChange={e => setFrom(e.target.value)} /></div>
          <div><label>To</label><input type="date" value={to} onChange={e => setTo(e.target.value)} /></div>
          <div style={{ flex: '0 0 auto' }}>
            <button type="button" className="secondary" onClick={doExport} disabled={rows.length === 0}>⬇ Export CSV</button>
          </div>
        </div>

        {!isParts ? (
          <div className="table-wrap">
          <table style={{ marginTop: 12 }}>
            <thead>
              <tr>
                <th>{tab === 'daily' ? 'Date' : 'Month'}</th>
                <th className="right">Orders</th>
                <th className="right">Sales</th>
                <th className="right">Returns</th>
                <th className="right">Net</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.period}>
                  <td>{r.period}</td>
                  <td className="right">{r.orders}</td>
                  <td className="right">{kip(r.sales)}</td>
                  <td className="right">{r.returns > 0 ? '−' + kip(r.returns) : '—'}</td>
                  <td className="right"><b>{kip(r.net)}</b></td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={5} className="muted">No sales in this period.</td></tr>}
            </tbody>
            {rows.length > 0 && (
              <tfoot>
                <tr>
                  <td><b>Total</b></td>
                  <td className="right"><b>{sum('orders')}</b></td>
                  <td className="right"><b>{kip(sum('sales'))}</b></td>
                  <td className="right"><b>{sum('returns') > 0 ? '−' + kip(sum('returns')) : '—'}</b></td>
                  <td className="right"><b>{kip(sum('net'))}</b></td>
                </tr>
              </tfoot>
            )}
          </table>
          </div>
        ) : (
          <div className="table-wrap">
          <table style={{ marginTop: 12 }}>
            <thead>
              <tr>
                <th>SKU</th><th>Part</th>
                <th className="right">Qty sold</th><th className="right">Revenue</th>
                <th className="right">Returned</th><th className="right">Net qty</th><th className="right">Net revenue</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.part_id}>
                  <td>{r.sku}</td>
                  <td>{r.name}{r.name_lao ? <span lang="lo" className="muted"> / {r.name_lao}</span> : ''}</td>
                  <td className="right">{r.qty_sold}</td>
                  <td className="right">{kip(r.revenue)}</td>
                  <td className="right">{r.qty_returned > 0 ? r.qty_returned : '—'}</td>
                  <td className="right">{r.net_qty}</td>
                  <td className="right"><b>{kip(r.net_revenue)}</b></td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={7} className="muted">No sales in this period.</td></tr>}
            </tbody>
            {rows.length > 0 && (
              <tfoot>
                <tr>
                  <td colSpan={2}><b>Total</b></td>
                  <td className="right"><b>{sum('qty_sold')}</b></td>
                  <td className="right"><b>{kip(sum('revenue'))}</b></td>
                  <td className="right"><b>{sum('qty_returned') || '—'}</b></td>
                  <td className="right"><b>{sum('net_qty')}</b></td>
                  <td className="right"><b>{kip(sum('net_revenue'))}</b></td>
                </tr>
              </tfoot>
            )}
          </table>
          </div>
        )}
      </div>
    </>
  );
}
