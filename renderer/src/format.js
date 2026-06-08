// Money formatting for Lao Kip (₭): thousands separators, no decimals.
// e.g. kip(50000) -> "50,000 ₭"
export function kip(n) {
  const v = Math.round(Number(n) || 0);
  return v.toLocaleString('en-US') + ' ₭';
}
