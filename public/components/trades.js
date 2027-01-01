import { stamp, esc, fmt, signed } from '../core/format.js';
import { table, stock, name, empty } from '../core/selectors.js';

function tradeTable(t, uid = null) {
  let headers = ['時間', '選手', '買方', '賣方', '股數', '成交價', '類型'];
  if (uid) headers.push('已實現損益');
  return t.length
    ? table(
        headers,
        t.map((t) => {
          let buyer = t.buyer === uid,
            short = ['short', 'short/cover'].includes(t.kind),
            cover = ['cover', 'short/cover'].includes(t.kind);
          let type = t.kind==='liquidation-correction'?'破產清算更正':t.kind==='self'?'自成交':uid ? (buyer ? (cover ? '回補' : '買入') : short ? '放空' : '賣出') : t.kind;
          let row = [
            stamp(t.t),
            esc(stock(t.k)?.name || t.k),
            name(t.buyer),
            name(t.seller),
            fmt(t.q),
            fmt(t.price),
            esc(type),
          ];
          if (uid) {
            let pnl = buyer ? t.buyerPnl : t.sellerPnl,
              estimated = buyer ? t.buyerPnlEstimated : t.sellerPnlEstimated,
              closing = buyer ? cover : !short;
            row.push(
              pnl == null
                ? closing
                  ? '—（無成本紀錄）'
                  : '—'
                : signed(pnl) + (estimated ? '*' : ''),
            );
          }
          return row;
        }),
      ) +
        (uid
          ? '<p class="muted">平倉才計算已實現損益。買入、放空開倉不計損益；* 代表舊空單依成交紀錄估算。</p>'
          : '')
    : empty('尚無交易紀錄');
}
export { tradeTable };
