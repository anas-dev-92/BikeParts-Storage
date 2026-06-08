import { kip } from './format.js';

function esc(s) {
  return String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
}

// Open a print-friendly receipt/invoice window for a sale or purchase document.
// kind: 'sale' | 'purchase'; doc: the object returned by GET /api/sales|purchases/:id
export function printReceipt({ kind, doc, shop = 'BikeParts Storage' }) {
  const isSale = kind === 'sale';
  const priceKey = isSale ? 'unit_price' : 'unit_cost';
  const partyLabel = isSale ? 'Customer / ລູກຄ້າ' : 'Supplier / ຜູ້ສະໜອງ';
  const party = isSale ? doc.customer : doc.supplier;
  const heading = isSale ? 'SALE RECEIPT / ໃບຂາຍ' : 'PURCHASE / ໃບຊື້';

  const rows = doc.items.map((i) => `
    <tr>
      <td>${esc(i.name)}${i.name_lao ? `<br><span class="lo">${esc(i.name_lao)}</span>` : ''}<br><span class="sku">${esc(i.sku)}</span></td>
      <td class="r">${i.qty}</td>
      <td class="r">${kip(i[priceKey])}</td>
      <td class="r">${kip(i.qty * i[priceKey])}</td>
    </tr>`).join('');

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
  <div class="heading">${esc(heading)} #${doc.id}</div>
  <div class="meta">
    <div><span>Date / ວັນທີ</span><span>${esc(doc.doc_date)}</span></div>
    <div><span>${partyLabel}</span><span>${esc(party || '-')}</span></div>
  </div>
  <table>
    <thead><tr><th>Item</th><th class="r">Qty</th><th class="r">Price</th><th class="r">Total</th></tr></thead>
    <tbody>${rows}</tbody>
    <tfoot><tr><td colspan="3" class="r">TOTAL</td><td class="r">${kip(doc.total)}</td></tr></tfoot>
  </table>
  ${doc.notes ? `<div class="meta" style="margin-top:8px">Note: ${esc(doc.notes)}</div>` : ''}
  <div class="foot">Thank you / ຂອບໃຈ</div>
  <script>window.onload = function () { window.print(); };</script>
</body></html>`;

  const w = window.open('', '_blank', 'width=420,height=680');
  if (!w) { alert('Could not open print window (popup blocked).'); return; }
  w.document.write(html);
  w.document.close();
}
