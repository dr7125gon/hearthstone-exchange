const $ = (id) => document.getElementById(id),
  fmt = (v) => (v == null ? '—' : Number(v).toLocaleString('zh-TW', { maximumFractionDigits: 2 })),
  esc = (s) =>
    String(s ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    ),
  stamp = (t) => new Date(t).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false }),
  w = (r) => (r <= 50 ? 3 : 1) / Math.sqrt(r);
const signed = (v) =>
  v == null
    ? '—'
    : '<span class="' +
      (v > 0 ? 'positive' : v < 0 ? 'negative' : 'muted') +
      '">' +
      (v > 0 ? '+' : '') +
      fmt(v) +
      '</span>';
const orderLabel = (o) =>
  ({ short: '融券放空', cover: '融券回補', buy: '買入', sell: '賣出', finance: '融資買入' })[
    o.kind || o.side
  ] || o.side;
export { $, orderLabel, esc, fmt, stamp, signed, w };
