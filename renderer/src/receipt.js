import { kip } from './format.js';
import { api } from './api.js';

function esc(s) {
  return String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
}

// Open a print-friendly receipt/invoice window.
// kind: 'sale' | 'purchase' | 'invoice'; doc: the object from GET /api/<kind>s/:id
// Shop identity comes from the admin-editable Settings page.
export async function printReceipt({ kind, doc }) {
  let settings = {};
  try { settings = await api.get('/api/settings'); } catch { /* print with defaults */ }
  const shop = settings.shop_name || 'BikeParts Storage';
  const isPurchase = kind === 'purchase';
  const priceKey = isPurchase ? 'unit_cost' : 'unit_price';
  const partyLabel = isPurchase ? 'Supplier / ຜູ້ສະໜອງ' : 'Customer / ລູກຄ້າ';
  const party = isPurchase ? doc.supplier : (doc.customer_name || doc.customer);
  const heading = { sale: 'SALE RECEIPT / ໃບຂາຍ', purchase: 'PURCHASE / ໃບຊື້', invoice: 'INVOICE / ໃບເກັບເງິນ' }[kind];

  const rows = doc.items.map((i) => `
    <tr>
      <td>${esc(i.name)}${i.name_lao ? `<br><span class="lo">${esc(i.name_lao)}</span>` : ''}<br><span class="sku">${esc(i.sku)}${kind === 'invoice' ? ` · sale #${i.sale_id}` : ''}</span></td>
      <td class="r">${i.qty}</td>
      <td class="r">${kip(i[priceKey])}</td>
      <td class="r">${kip(i.qty * i[priceKey])}</td>
    </tr>`).join('');

  // For sales and invoices, show payment state when the document isn't settled.
  const hasFinance = !isPurchase && doc.balance !== undefined && doc.balance !== null;
  const financeRows = hasFinance && (doc.balance > 0.001 || (doc.returned || 0) > 0) ? `
    ${(doc.returned || 0) > 0 ? `<tr><td colspan="3" class="r">Returned / ສົ່ງຄືນ</td><td class="r">−${kip(doc.returned)}</td></tr>` : ''}
    <tr><td colspan="3" class="r">Paid / ຈ່າຍແລ້ວ</td><td class="r">${kip(doc.paid || 0)}</td></tr>
    <tr><td colspan="3" class="r">Balance / ຍັງຄ້າງ</td><td class="r">${kip(doc.balance)}</td></tr>` : '';

  const html = `<!doctype html>
<html><head><meta charset="utf-8"><title>${esc(heading)} #${doc.id}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', Tahoma, sans-serif; width: 80mm; margin: 0 auto; padding: 8px 10px; color: #000; }
  h1 { font-size: 16px; text-align: center; margin: 0 0 2px; }
  .heading { text-align: center; font-size: 12px; margin-bottom: 8px; }
  .meta { font-size: 11px; margin-bottom: 6px; }
  .meta div { display: flex; justify-content: space-between; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; }
  th, td { padding: 3px 2px; text-align: left; vertical-align: top; }
  thead th { border-bottom: 1px solid #000; }
  .r { text-align: right; white-space: nowrap; }
  .sku, .lo { color: #555; font-size: 10px; }
  tfoot td { border-top: 1px solid #000; font-weight: bold; font-size: 13px; padding-top: 6px; }
  .foot { text-align: center; font-size: 10px; margin-top: 12px; color: #555; }
  @media print { @page { margin: 4mm; } }
</style></head>
<body>
  <h1>${esc(shop)}</h1>
  ${settings.shop_address ? `<div class="heading">${esc(settings.shop_address)}</div>` : ''}
  ${settings.shop_phone ? `<div class="heading">☎ ${esc(settings.shop_phone)}</div>` : ''}
  <div class="heading">${esc(heading)} #${doc.id}</div>
  <div class="meta">
    <div><span>Date / ວັນທີ</span><span>${esc(doc.doc_date)}</span></div>
    <div><span>${partyLabel}</span><span>${esc(party || '-')}</span></div>
    ${doc.customer_phone ? `<div><span>Phone / ເບີໂທ</span><span>${esc(doc.customer_phone)}</span></div>` : ''}
    ${(doc.eff_due_date || doc.due_date) ? `<div><span>Due / ກຳນົດຈ່າຍ</span><span>${esc(doc.eff_due_date || doc.due_date)}</span></div>` : ''}
  </div>
  <table>
    <thead><tr><th>Item</th><th class="r">Qty</th><th class="r">Price</th><th class="r">Total</th></tr></thead>
    <tbody>${rows}</tbody>
    <tfoot>
      <tr><td colspan="3" class="r">TOTAL</td><td class="r">${kip(doc.total)}</td></tr>
      ${financeRows}
    </tfoot>
  </table>
  ${doc.notes ? `<div class="meta" style="margin-top:8px">Note: ${esc(doc.notes)}</div>` : ''}
  <div class="foot">${esc(settings.receipt_footer || 'Thank you / ຂອບໃຈ')}</div>
  <script>window.onload = function () { window.print(); };</script>
</body></html>`;

  const w = window.open('', '_blank', 'width=420,height=680');
  if (!w) { alert('Could not open print window (popup blocked).'); return; }
  w.document.write(html);
  w.document.close();
}
