// Money formatting for Lao Kip (₭): thousands separators, no decimals.
// e.g. kip(50000) -> "50,000 ₭"
export function kip(n) {
  const v = Math.round(Number(n) || 0);
  return v.toLocaleString('en-US') + ' ₭';
}

// Payment status of a sale/invoice row carrying {balance, paid, is_overdue}.
export function payStatus(row) {
  const bal = Number(row.balance || 0);
  if (bal < -0.001) return { label: 'Refund due', cls: 'refund' };
  if (bal <= 0.001) return { label: 'Paid', cls: 'ok' };
  if (row.is_overdue) return { label: 'Overdue', cls: 'low' };
  if (Number(row.paid || 0) > 0) return { label: 'Partial', cls: 'part' };
  return { label: 'Unpaid', cls: 'unpaid' };
}

// Today's LOCAL calendar date as YYYY-MM-DD (toISOString would be UTC and
// stamp documents with yesterday's date before 7:00 in Laos).
export function localDate() {
  return new Date().toLocaleDateString('en-CA');
}

// Shared option shapes for the Combobox pickers.
export function partOption(p) {
  return {
    value: p.part_id,
    label: `${p.sku} — ${p.name}${p.name_lao ? ` / ${p.name_lao}` : ''}`,
    hint: `stock ${p.qty_on_hand}`
  };
}
export function customerOption(c) {
  return { value: c.id, label: c.name, hint: c.phone || '' };
}
