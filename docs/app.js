// ../../../../tmp/exchange-backup-CTaKFr/components/clock.js
function updateClock() {
  document.querySelectorAll("[data-end]").forEach((e) => {
    let n = Math.max(0, Math.ceil((Number(e.dataset.end) - Date.now()) / 1e3));
    e.textContent = Math.floor(n / 3600).toString().padStart(2, "0") + ":" + Math.floor(n % 3600 / 60).toString().padStart(2, "0") + ":" + (n % 60).toString().padStart(2, "0");
  });
}

// ../../../../tmp/exchange-backup-CTaKFr/core/publicSnapshot.js
async function readPublicSnapshot() {
  return null;
}

// ../../../../tmp/exchange-backup-CTaKFr/core/parts.js
function shareData(old, next) {
  if (old === next || !old || !next || typeof old !== "object" || typeof next !== "object" || Array.isArray(old) !== Array.isArray(next))
    return next;
  const keys = Object.keys(next);
  let equal = keys.length === Object.keys(old).length;
  for (const k of keys) {
    if (!Object.hasOwn(old, k)) {
      equal = false;
      continue;
    }
    next[k] = shareData(old[k], next[k]);
    if (next[k] !== old[k]) equal = false;
  }
  return equal ? old : next;
}
var previous = /* @__PURE__ */ new WeakMap();
function part(element, inputs, build) {
  const last = previous.get(element);
  if (last && last.inputs.length === inputs.length && inputs.every((x, i) => x === last.inputs[i]))
    return;
  const html = build();
  if (html !== last?.html) element.innerHTML = html;
  previous.set(element, { inputs, html });
}
var tables = /* @__PURE__ */ new WeakMap();
function keyedRows(body, items, key, cells) {
  let rows = tables.get(body);
  if (!rows) tables.set(body, rows = /* @__PURE__ */ new Map());
  const keep = /* @__PURE__ */ new Set();
  let cursor = body.firstElementChild;
  for (const [i, item] of items.entries()) {
    const id = key(item);
    keep.add(id);
    let row = rows.get(id);
    if (!row) {
      row = document.createElement("tr");
      rows.set(id, row);
    }
    cells(row, item, i);
    if (cursor !== row) body.insertBefore(row, cursor);
    cursor = row.nextElementSibling;
  }
  for (const [id, row] of rows)
    if (!keep.has(id)) {
      row.remove();
      rows.delete(id);
    }
}
var rowHTML = (cells) => cells.map((c) => "<td>" + c + "</td>").join("");

// ../../../../tmp/exchange-backup-CTaKFr/core/format.js
var $ = (id) => document.getElementById(id);
var fmt = (v) => v == null ? "\u2014" : Number(v).toLocaleString("zh-TW", { maximumFractionDigits: 2 });
var esc = (s) => String(s ?? "").replace(
  /[&<>"']/g,
  (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
);
var stamp2 = (t) => new Date(t).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false });
var w = (r) => (r <= 50 ? 3 : 1) / Math.sqrt(r);
var signed = (v) => v == null ? "\u2014" : '<span class="' + (v > 0 ? "positive" : v < 0 ? "negative" : "muted") + '">' + (v > 0 ? "+" : "") + fmt(v) + "</span>";
var orderLabel = (o) => ({ short: "\u878D\u5238\u653E\u7A7A", cover: "\u878D\u5238\u56DE\u88DC", buy: "\u8CB7\u5165", sell: "\u8CE3\u51FA", finance: "\u878D\u8CC7\u8CB7\u5165" })[o.kind || o.side] || o.side;

// ../../../../tmp/exchange-backup-CTaKFr/core/state.js
var ui = {
  achievementFilter: "all",
  achievementCategory: "all",
  achievementSearch: "",
  showInactiveAchievements: false,
  openHistoryMonths: /* @__PURE__ */ new Set(),
  seasonChoice: "auto",
  S: null,
  page: "market",
  marketRegion: "AP",
  selected: null,
  player: null,
  search: "",
  busy: false,
  adminKey: "",
  noticeTimer: null
};

// ../../../../tmp/exchange-backup-CTaKFr/core/selectors.js
var bySymbol = /* @__PURE__ */ new WeakMap();
function lookup(list, k) {
  if (!bySymbol.has(list)) bySymbol.set(list, new Map(list.map((x) => [x.id, x])));
  return bySymbol.get(list).get(k);
}
var me = () => ui.S.users.find((a) => a.id === ui.S.u);
var stocks = () => ui.S.stocks.filter((x) => x.status === "live");
var stock = (k) => lookup(ui.S.stocks, k);
var name = (u) => esc(ui.S.accounts[u] || u);
var btn = (t, attr = "") => "<button " + attr + ">" + esc(t) + "</button>";
var field = (l, html) => '<label class="field">' + l + html + "</label>";
var num = (id, v = 1) => '<input id="' + id + '" type="number" min="1" step="1" value="' + v + '">';
var empty = (t) => '<div class="blank">' + esc(t) + "</div>";
var table = (headers, rows) => '<div class="scroll"><table><thead><tr>' + headers.map((h) => "<th>" + h + "</th>").join("") + "</tr></thead><tbody>" + rows.map((r) => "<tr>" + r.map((c) => "<td>" + c + "</td>").join("") + "</tr>").join("") + "</tbody></table></div>";
var tag = (s) => '<span class="tag">' + esc(s) + "</span>";
var metric = (l, v) => '<div class="metric"><small>' + l + "</small><strong>" + v + "</strong></div>";
var marketName = (r) => ({ AP: "\u4E9E\u80A1", NA: "\u7F8E\u80A1", EU: "\u6B50\u80A1" })[r] || r;
var regionOf = (x) => x?.region || "AP";
var rawName = (x) => x?.rawName ?? x?.name;
var currentMarket = () => ui.S.markets?.[ui.marketRegion] || (ui.marketRegion === "AP" ? { source: ui.S.source, error: ui.S.error, fresh: !!ui.S.source } : { source: null, error: "\u7B49\u5F85\u8A72\u5340\u5FEB\u7167", fresh: false });

// ../../../../tmp/exchange-backup-CTaKFr/components/prices.js
function settlementNotice() {
  let m = currentMarket();
  if (m.open === false)
    return '<div class="panel"><strong>' + (ui.S.now < m.opens ? "\u672C\u5340\u5C1A\u672A\u958B\u5E02\uFF0C\u958B\u5E02\u6642\u9593 " + stamp2(m.opens) : "\u672C\u5340\u5DF2\u4F11\u5E02\uFF0C\u6392\u540D\u8207\u6301\u5009\u51CD\u7D50") + '</strong><p class="muted">\u5168\u8CFD\u5B63\u65BC ' + stamp2(ui.S.cutoff) + " \u7D50\u7B97\uFF1B\u8ACB\u5207\u63DB\u81F3\u5176\u4ED6\u4ECD\u958B\u653E\u7684\u5E02\u5834\u6216\u65B0\u8CFD\u5B63\u5E33\u672C\u3002</p></div>";
  return m.convergence > 0 && !ui.S.settled ? '<div class="panel"><strong>\u7D50\u7B97\u65E5\uFF5C\u8DDD\u96E2\u4F11\u5E02 <span class="countdown" data-end="' + (m.cutoff || ui.S.cutoff) + '">\u2014</span></strong><p class="muted">\u9020\u5E02\u5831\u50F9\u9010\u6B65\u9760\u8FD1\u9810\u4F30\u7D50\u7B97\u50F9\uFF0C\u73A9\u5BB6\u4ECD\u53EF\u81EA\u7531\u639B\u55AE\uFF1B\u6210\u4EA4\u50F9\u4E0D\u6703\u88AB\u5F37\u5236\u4FEE\u6539\u3002</p></div>' : "";
}
function priceClass(x) {
  return x.dailyChange > 0 ? "price-up" : x.dailyChange < 0 ? "price-down" : "price-flat";
}
function priceChange(x) {
  if (x.dailyChange == null) return '<span class="muted">\u2014</span>';
  let delta = x.dailyChange, pct = x.dailyChangePct, sign = delta > 0 ? "+" : "", arrow = delta > 0 ? "\u25B2" : delta < 0 ? "\u25BC" : "\u2014";
  return '<span class="price-change ' + priceClass(x) + '" title="\u6628\u6536 ' + fmt(x.previousClose) + '">' + arrow + " " + sign + fmt(delta) + " <small>(" + sign + fmt(pct) + "%)</small></span>";
}
function rankMovement(x) {
  let d = x.rankChange;
  if (d == null) return '<span class="muted" title="\u7121\u6628\u65E5\u53EF\u9A57\u8B49\u6392\u540D">\u2014</span>';
  let cls = d > 0 ? "price-up" : d < 0 ? "price-down" : "price-flat", arrow = d > 0 ? "\u25B2" : d < 0 ? "\u25BC" : "\u2014";
  return '<span class="rank-change ' + cls + '" title="\u6628\u6392\u540D #' + fmt(x.previousRank) + '">' + arrow + " " + fmt(Math.abs(d)) + "</span>";
}
function lastPrice(x) {
  return '<span class="' + priceClass(x) + '">' + fmt(x.last) + "</span>";
}

// ../../../../tmp/exchange-backup-CTaKFr/pages/history.js
function history() {
  let h = ui.S.history.slice().reverse(), official = h.filter((m) => m.month !== "2026-12");
  let stats = Object.keys(ui.S.accounts).filter((u) => u !== "mm").map((u) => {
    let rows = official.flatMap(
      (m) => m.results.map((a, i) => ({ ...a, rank: i + 1 })).filter((a) => a.u === u)
    );
    return [
      name(u),
      rows.filter((a) => a.rank === 1).length,
      rows.filter((a) => a.rank <= 3).length,
      fmt(rows.length ? Math.max(...rows.map((a) => a.score ?? a.cash)) : null),
      rows.reduce((n, a) => n + (a.bankruptcies ?? (a.bankrupt ? 1 : 0)), 0),
      rows.reduce((n, a) => n + (a.deliveryDefaults || 0), 0),
      rows.length
    ];
  });
  const precise = (v) => v == null ? "\u2014" : Number(v).toLocaleString("zh-TW", { maximumFractionDigits: 8 });
  return '<div class="panel"><h2>\u751F\u6DAF\u69AE\u8B7D\uFF08\u6B63\u5F0F\u8CFD\u5B63\uFF09</h2>' + table(["\u73A9\u5BB6", "\u51A0\u8ECD", "\u524D\u4E09", "\u6700\u9AD8\u7D50\u7B97\u8CC7\u7522", "\u7834\u7522", "\u9055\u7D04\u4EA4\u5272", "\u53C3\u8207\u8CFD\u5B63"], stats) + "</div>" + h.map((m) => {
    let rows = m.settlementStocks || Object.entries(m.rates || {}).map(([id, price]) => ({
      id,
      name: m.stockNames?.[id] || id,
      price
    }));
    let detail2 = ui.openHistoryMonths.has(m.month), own = m.results.find((r) => r.u === ui.S.u), d = own?.settlement;
    return '<div class="panel"><div class="row between"><h2>' + esc(m.month) + " " + (m.month === "2026-12" ? "\u6E2C\u8A66 " : "") + '\u7D50\u7B97</h2><button data-historymonth="' + esc(m.month) + '">' + (detail2 ? "\u6536\u8D77\u7D50\u7B97\u660E\u7D30" : "\u5C55\u958B\u7D50\u7B97\u660E\u7D30") + "</button></div>" + (m.month === "2026-12" && ui.S.seasons ? '<p class="gold">\u6E2C\u8A66\u7D00\u9304\u5C07\u65BC ' + stamp2(ui.S.seasons.testPurgeAt) + " \u81EA\u52D5\u522A\u9664</p>" : "") + '<p class="muted">\u6392\u540D\u5FEB\u7167\uFF1A' + (m.source ? stamp2(m.source.end) : "\u7121") + (m.sources ? " \xB7 " + ["NA", "EU"].filter((r) => m.sources[r]).map((r) => marketName(r) + " " + stamp2(m.sources[r].end)).join(" \xB7 ") : "") + (m.forced ? " \xB7 \u7BA1\u7406\u54E1\u78BA\u8A8D\u7D50\u7B97" : "") + "</p>" + table(
      ["\u540D\u6B21", "\u73A9\u5BB6", "\u7AF6\u8CFD\u8CC7\u7522", "\u6700\u7D42\u73FE\u91D1", "\u5831\u916C\u7387", "\u7834\u7522\u6B21\u6578", "\u9055\u7D04\u4EA4\u5272"],
      m.results.map((a, i) => [
        i + 1,
        name(a.u),
        fmt(a.score ?? a.cash),
        fmt(a.cash),
        fmt(((a.score ?? a.cash) / 1e6 - 1) * 100) + "%",
        fmt(a.bankruptcies ?? (a.bankrupt ? 1 : 0)),
        fmt(a.deliveryDefaults || 0)
      ])
    ) + (detail2 ? '<h3 style="margin-top:18px">\u6700\u7D42\u80A1\u7968\u7D50\u7B97\u50F9</h3>' + table(
      ["\u9078\u624B", "\u6700\u7D42\u6392\u540D", "\u6BCF\u80A1\u7D50\u7B97\u50F9", "\u73A9\u5BB6\u6301\u6709\u80A1\u6578"],
      rows.map((x) => [
        esc(x.name),
        x.rank ? "#" + fmt(x.rank) : "\u2014",
        precise(x.price),
        fmt(x.shares)
      ])
    ) + '<p class="muted">\u6BCF\u80A1\u7D50\u7B97\u50F9\u4F9D\u6700\u7D42\u6709\u6548\u6392\u540D\u8207\u7D50\u7B97\u6C60\u8A08\u7B97\uFF1B\u5BE6\u969B\u865B\u64EC\u5143\u4F9D\u65E2\u5B9A\u6574\u6578\u5206\u914D\u898F\u5247\u5165\u5E33\u3002</p>' + (d ? '<h3>\u6211\u7684\u7D50\u7B97\u5E33\u672C</h3><div class="triple">' + metric("\u7D50\u7B97\u524D\u73FE\u91D1", fmt(d.initialCash)) + metric("\u6301\u80A1\u7D50\u7B97\u6536\u5165", fmt(d.longPaid)) + (d.lentPaid ? metric("\u51FA\u501F\u7D50\u7B97\u6536\u5165", fmt(d.lentPaid)) : "") + metric("\u7A7A\u55AE\u91CB\u653E\u6B3E", fmt(d.shortReleased)) + metric("\u7A7A\u55AE\u5BE6\u4ED8", fmt(d.shortPaid)) + metric("\u511F\u9084\u9280\u884C", fmt(d.bankPaid)) + metric("\u7834\u7522\u6C92\u6536", fmt(d.forfeited)) + metric("\u6700\u7D42\u73FE\u91D1", fmt(own.cash)) + metric("\u5FA9\u6D3B\u6263\u9664", fmt(own.rescueFunding)) + metric("\u7AF6\u8CFD\u8CC7\u7522", fmt(own.score)) + "</div>" + table(
      ["\u9078\u624B", "\u65B9\u5411", "\u80A1\u6578", "\u7D50\u7B97\u50F9", "\u5165\u5E33\uFF0F\u61C9\u4ED8", "\u5DF2\u5BE6\u73FE\u640D\u76CA"],
      d.positions.map((x) => [
        esc(m.stockNames?.[x.k] || x.k),
        x.side === "long" ? "\u6301\u80A1" : x.side === "lent" ? "\u51FA\u501F\u80A1\u7968" : "\u7A7A\u55AE",
        fmt(x.q),
        precise(x.price),
        signed(x.amount),
        signed(x.pnl)
      ])
    ) : "") : "") + "</div>";
  }).join("") + (h.length ? "" : empty("\u76EE\u524D\u5C1A\u7121\u5DF2\u7D50\u7B97\u7684\u6B63\u5F0F\u8CFD\u5B63"));
}

// ../../../../tmp/exchange-backup-CTaKFr/pages/achievements.js
function achievementPage(a) {
  let rows = ui.S.achievements || [], unlocked = rows.filter((r) => r.unlocked), current = rows.find((r) => r.id === ui.S.activeTitle);
  let filtered = rows.filter(
    (r) => (ui.achievementFilter === "all" || ui.achievementFilter === "unlocked" === r.unlocked) && (ui.achievementCategory === "all" || r.category === ui.achievementCategory) && (!ui.achievementSearch || (r.title + " " + r.condition).toLowerCase().includes(ui.achievementSearch.toLowerCase()))
  );
  let groups = [
    ["wealth", "\u8CA1\u5BCC\u7A31\u865F"],
    ["bankrupt", "\u7834\u7522\u7A31\u865F"]
  ], kinds = [
    ["fan", "\u7C89\u7D72"],
    ["anti", "\u9ED1\u7C89"],
    ["shareholder", "\u5927\u80A1\u6771"]
  ];
  let opts = (items, selected) => items.map(
    ([id, label]) => '<option value="' + id + '" ' + (selected === id ? "selected" : "") + ">" + label + "</option>"
  ).join("");
  const equip = (r) => r.unlocked && a ? '<button class="achievement-equip" data-title="' + esc(r.id) + '" ' + (ui.S.activeTitle === r.id ? "disabled" : "") + ">" + (ui.S.activeTitle === r.id ? "\u4F69\u6234\u4E2D" : "\u4F69\u6234") + "</button>" : "";
  const progress = (r) => '<progress max="100" value="' + Math.max(0, Math.min(100, r.progress / r.target * 100)) + '" aria-label="\u89E3\u9396\u9032\u5EA6"></progress><small>' + fmt(Math.min(r.progress, r.target)) + (r.category === "shareholder" ? "%" : "") + " / " + fmt(r.target) + (r.category === "shareholder" ? "%" : "") + "</small>";
  let staticCards = groups.map(([k, label]) => {
    let list = filtered.filter((r) => r.category === k);
    return list.length ? '<div class="panel"><h2>' + label + '</h2><div class="achievement-grid">' + list.map(
      (r) => '<article class="achievement-card ' + (r.unlocked ? "unlocked" : "locked") + '"><div class="row between"><strong>' + esc(r.title) + '</strong><span class="tag">' + (r.unlocked ? "\u5DF2\u89E3\u9396" : "\u672A\u89E3\u9396") + "</span></div><p>" + esc(r.condition) + "</p>" + progress(r) + equip(r) + "</article>"
    ).join("") + "</div></div>" : "";
  }).join("");
  let stockRows = filtered.filter((r) => kinds.some(([k]) => k === r.category)), names = /* @__PURE__ */ new Map();
  for (let r of stockRows) {
    if (!names.has(r.name)) names.set(r.name, {});
    names.get(r.name)[r.category] = r;
  }
  let ongoing = [], inactive = [];
  for (let [n, rs] of names)
    (Object.values(rs).some((r) => r.unlocked || r.progress > 0) ? ongoing : inactive).push([
      n,
      rs
    ]);
  ongoing.sort(
    (a2, b) => Number(Object.values(b[1]).some((r) => r.unlocked)) - Number(Object.values(a2[1]).some((r) => r.unlocked)) || a2[0].localeCompare(b[0])
  );
  let cols = kinds.filter(
    ([k]) => ui.achievementCategory === "all" || ui.achievementCategory === k
  );
  function rowsTable(list) {
    return '<div class="achievement-table">' + table(
      ["\u9078\u624B", ...cols.map(([, label]) => label)],
      list.map(([n, rs]) => [
        esc(n),
        ...cols.map(([k]) => {
          let r = rs[k];
          return !r ? "\u2014" : r.unlocked ? '<div class="achievement-cell"><span class="gold">\u2713 \u5DF2\u89E3\u9396</span>' + equip(r) + "</div>" : r.progress > 0 ? '<div class="achievement-cell">' + progress(r) + "</div>" : '<span class="muted">\u672A\u958B\u59CB</span>';
        })
      ])
    ) + "</div>";
  }
  let shownInactive = ui.showInactiveAchievements || !!ui.achievementSearch;
  let stockSection = ui.achievementCategory === "all" || cols.length ? '<div class="panel"><h2>\u9078\u624B\u6210\u5C31</h2><div class="achievement-rules"><div><strong>\u7C89\u7D72</strong><span>\u55AE\u5B63\u505A\u591A\u5DF2\u5BE6\u73FE\u6DE8\u7372\u5229\u9054 10 \u842C</span></div><div><strong>\u9ED1\u7C89</strong><span>\u55AE\u5B63\u653E\u7A7A\u5DF2\u5BE6\u73FE\u6DE8\u7372\u5229\u9054 10 \u842C</span></div><div><strong>\u5927\u80A1\u6771</strong><span>\u5BE6\u969B\u6301\u6709\u767C\u884C\u80A1\u6578 20%\uFF081 \u842C\u80A1\u6642\u70BA 2,000 \u80A1\uFF09</span></div></div><p class="muted">\u53EA\u5C55\u958B\u5DF2\u958B\u59CB\u6216\u5DF2\u89E3\u9396\u7684\u9078\u624B\uFF1B\u9032\u5EA6\u70BA\u6B77\u53F2\u6700\u9AD8\u7D00\u9304\u3002\u6708\u5E95\u7D50\u7B97\u8A08\u5165\u640D\u76CA\uFF0C\u4E0D\u542B\u6D6E\u76C8\u3001\u9280\u884C\u5229\u606F\u53CA\u7834\u7522\u6C92\u6536\u3002</p>' + (ongoing.length ? rowsTable(ongoing) : empty("\u76EE\u524D\u6C92\u6709\u9032\u884C\u4E2D\u6216\u5DF2\u89E3\u9396\u7684\u9078\u624B\u6210\u5C31")) + (inactive.length ? '<div class="row between" style="margin-top:14px"><small>\u5C1A\u672A\u958B\u59CB\uFF1A' + inactive.length + " \u4F4D\u9078\u624B</small>" + (!ui.achievementSearch ? '<button id="toggleInactiveAch">' + (shownInactive ? "\u6536\u8D77\u672A\u958B\u59CB" : "\u986F\u793A\u672A\u958B\u59CB") + "</button>" : "") + "</div>" + (shownInactive ? rowsTable(inactive) : "") : "") + "</div>" : "";
  return '<div class="panel"><div class="row between"><div><h2>\u6211\u7684\u6210\u5C31</h2><p>\u5DF2\u89E3\u9396 <strong class="gold">' + unlocked.length + "</strong> / " + rows.length + "</p></div><div><small>\u76EE\u524D\u4F69\u6234</small><p>" + (current ? '<span class="achievement-title">' + esc(current.title) + "</span>" : "\u672A\u4F69\u6234\u7A31\u865F") + "</p>" + (current ? '<button data-title="">\u5378\u4E0B\u7A31\u865F</button>' : "") + '</div></div><p class="muted">\u6B63\u5F0F\u8CFD\u5B63\u7A31\u865F\u6C38\u4E45\u4FDD\u7559\uFF0C\u53EF\u81EA\u7531\u66F4\u63DB\uFF0C\u4E0D\u5F71\u97FF\u4EA4\u6613\u3002\u6E2C\u8A66\u8CFD\u5B63\u6210\u5C31\u4E0D\u5E36\u5165\u6B63\u5F0F\u8CFD\u5B63\u3002</p>' + (!a ? '<p class="gold">\u767B\u5165\u5F8C\u53EF\u67E5\u770B\u81EA\u5DF1\u7684\u9032\u5EA6\u8207\u4F69\u6234\u7A31\u865F\u3002</p>' : "") + '<div class="row"><select id="achFilter" aria-label="\u89E3\u9396\u72C0\u614B">' + opts(
    [
      ["all", "\u5168\u90E8\u6210\u5C31"],
      ["unlocked", "\u5DF2\u89E3\u9396"],
      ["locked", "\u672A\u89E3\u9396"]
    ],
    ui.achievementFilter
  ) + '</select><select id="achCategory" aria-label="\u6210\u5C31\u985E\u5225">' + opts([["all", "\u5168\u90E8\u985E\u5225"], ...groups, ...kinds], ui.achievementCategory) + '</select><input id="achSearch" type="search" placeholder="\u641C\u5C0B\u7A31\u865F\u6216\u9078\u624B" value="' + esc(ui.achievementSearch) + '"></div></div>' + staticCards + stockSection + (!filtered.length && !stockSection ? empty("\u6C92\u6709\u7B26\u5408\u689D\u4EF6\u7684\u6210\u5C31") : "");
}

// ../../../../tmp/exchange-backup-CTaKFr/pages/players.js
function players(host) {
  part(
    host,
    [],
    () => '<div class="panel"><h2>\u73A9\u5BB6\u6392\u884C</h2><p class="muted">\u4F9D\u7AF6\u8CFD\u8CC7\u7522\uFF08\u6DE8\u8CC7\u7522\u6263\u9664\u672C\u5B63\u5FA9\u6D3B\u6CE8\u8CC7\uFF09\u6392\u5E8F\u3002</p>' + table(
      [
        "\u540D\u6B21",
        "\u73A9\u5BB6",
        "\u7A31\u865F",
        "\u7AF6\u8CFD\u8CC7\u7522",
        "\u6DE8\u8CC7\u7522",
        "\u9280\u884C\u8CA0\u50B5",
        "\u4ECA\u65E5\u7E3D\u640D\u76CA",
        "\u4ECA\u65E5\u5831\u916C\u7387",
        "\u6E05\u7B97\u4F30\u503C",
        "\u73FE\u91D1",
        "\u7834\u7522\u6B21\u6578",
        "\u9055\u7D04\u4EA4\u5272\u6B21\u6578",
        "\u72C0\u614B"
      ],
      []
    ) + "</div>"
  );
  keyedRows(
    host.querySelector("tbody"),
    ui.S.users,
    (a) => a.id,
    (row, a, i) => {
      part(
        row,
        [a, i],
        () => rowHTML([
          i + 1,
          btn(a.name, 'data-player="' + a.id + '"'),
          a.title ? '<span class="achievement-title">' + esc(a.title) + "</span>" : "\u2014",
          fmt(a.score ?? a.equity),
          fmt(a.equity),
          fmt(a.debt || 0),
          signed(a.dailyPnl),
          a.dailyBase > 0 ? signed(a.dailyPnl / a.dailyBase * 100) + "%" : "\u2014",
          fmt(a.liquid),
          fmt(a.cash),
          fmt(a.lifetimeBankruptcies || 0),
          fmt(a.lifetimeDeliveryDefaults || 0),
          (a.bankrupt ? tag("\u7834\u7522") : tag("\u4EA4\u6613\u4E2D")) + (a.lifetimeDeliveryDefaults ? " " + tag("\u9055\u7D04\u4EA4\u5272") : "")
        ])
      );
    }
  );
}

// ../../../../tmp/exchange-backup-CTaKFr/components/trades.js
function tradeTable(t, uid = null) {
  let headers = ["\u6642\u9593", "\u9078\u624B", "\u8CB7\u65B9", "\u8CE3\u65B9", "\u80A1\u6578", "\u6210\u4EA4\u50F9", "\u985E\u578B"];
  if (uid) headers.push("\u5DF2\u5BE6\u73FE\u640D\u76CA");
  return t.length ? table(
    headers,
    t.map((t2) => {
      let buyer = t2.buyer === uid, short = ["short", "short/cover"].includes(t2.kind), cover = ["cover", "short/cover"].includes(t2.kind);
      let type = t2.kind === "liquidation-correction" ? "\u7834\u7522\u6E05\u7B97\u66F4\u6B63" : t2.kind === "self" ? "\u81EA\u6210\u4EA4" : uid ? buyer ? cover ? "\u56DE\u88DC" : "\u8CB7\u5165" : short ? "\u653E\u7A7A" : "\u8CE3\u51FA" : t2.kind;
      let row = [
        stamp2(t2.t),
        esc(stock(t2.k)?.name || t2.k),
        name(t2.buyer),
        name(t2.seller),
        fmt(t2.q),
        fmt(t2.price),
        esc(type)
      ];
      if (uid) {
        let pnl = buyer ? t2.buyerPnl : t2.sellerPnl, estimated = buyer ? t2.buyerPnlEstimated : t2.sellerPnlEstimated, closing = buyer ? cover : !short;
        row.push(
          pnl == null ? closing ? "\u2014\uFF08\u7121\u6210\u672C\u7D00\u9304\uFF09" : "\u2014" : signed(pnl) + (estimated ? "*" : "")
        );
      }
      return row;
    })
  ) + (uid ? '<p class="muted">\u5E73\u5009\u624D\u8A08\u7B97\u5DF2\u5BE6\u73FE\u640D\u76CA\u3002\u8CB7\u5165\u3001\u653E\u7A7A\u958B\u5009\u4E0D\u8A08\u640D\u76CA\uFF1B* \u4EE3\u8868\u820A\u7A7A\u55AE\u4F9D\u6210\u4EA4\u7D00\u9304\u4F30\u7B97\u3002</p>' : "") : empty("\u5C1A\u7121\u4EA4\u6613\u7D00\u9304");
}

// ../../../../tmp/exchange-backup-CTaKFr/pages/orders.js
function ordersPage() {
  if (!me()) return empty("\u8ACB\u5148\u767B\u5165");
  let status = {
    waiting: "\u7B49\u5F85\u89F8\u767C",
    sent: "\u5DF2\u89F8\u767C\uFF08\u82E5\u672A\u6210\u4EA4\uFF0C\u8ACB\u81F3\u4E0A\u65B9\u64A4\u55AE\uFF09",
    failed: "\u5931\u6557",
    cancelled: "\u5DF2\u64A4\u55AE"
  };
  let trigger = {
    above: "\u6210\u4EA4\u50F9 \u2265",
    below: "\u6210\u4EA4\u50F9 \u2264",
    rankup: "\u540D\u6B21\u9032\u5165\u524D",
    rankdown: "\u540D\u6B21\u8DCC\u51FA"
  };
  let conditionTable = (cs) => table(
    ["\u9078\u624B", "\u65B9\u5411", "\u689D\u4EF6", "\u76EE\u6A19", "\u80A1\u6578", "\u59D4\u8A17\u50F9", "\u72C0\u614B", "\u64CD\u4F5C"],
    cs.map((c) => [
      esc(stock(c.k)?.name),
      esc(orderLabel(c)),
      esc(trigger[c.trigger] || c.trigger),
      fmt(c.target),
      fmt(c.q),
      c.type === "market" ? "\u5E02\u50F9" : fmt(c.price),
      esc(status[c.status] || c.status) + (c.error ? " \xB7 " + esc(c.error) : ""),
      c.status === "waiting" ? '<div class="row">' + btn("\u6539\u50F9\uFF0F\u6539\u91CF", 'data-edit-condition="' + c.id + '"') + btn("\u64A4\u92B7\u689D\u4EF6\u55AE", 'data-cc="' + c.id + '"') + "</div>" : "\u2014"
    ])
  );
  let waiting = ui.S.conditions.filter((c) => c.status === "waiting"), ended = ui.S.conditions.filter((c) => c.status !== "waiting");
  return '<div class="panel"><h2>\u672A\u6210\u4EA4\u59D4\u8A17</h2>' + (ui.S.orders.length ? table(
    ["\u6642\u9593", "\u80A1\u7968", "\u65B9\u5411", "\u5269\u9918\u80A1\u6578", "\u9650\u50F9", "\u64CD\u4F5C"],
    ui.S.orders.map((o) => [
      stamp2(o.t),
      esc(stock(o.k)?.name),
      esc(orderLabel(o)),
      fmt(o.q),
      fmt(o.price) + (stock(o.k)?.priceLimit && (o.price < stock(o.k).priceLimit.lower || o.price > stock(o.k).priceLimit.upper) ? " \xB7 \u66AB\u505C\u64AE\u5408\uFF08\u8D85\u51FA\u6F32\u8DCC\u505C\uFF09" : ""),
      '<div class="row">' + btn("\u6539\u50F9\uFF0F\u6539\u91CF", 'data-edit-order="' + o.id + '"') + btn("\u64A4\u55AE", 'data-cancel="' + o.id + '"') + "</div>"
    ])
  ) : empty("\u76EE\u524D\u6C92\u6709\u672A\u6210\u4EA4\u59D4\u8A17")) + '<p class="muted">\u540C\u50F9\u6E1B\u91CF\u4FDD\u7559\u6392\u968A\u9806\u4F4D\uFF1B\u6539\u50F9\u6216\u589E\u52A0\u80A1\u6578\u91CD\u65B0\u6392\u968A\uFF0C\u5DF2\u6210\u4EA4\u90E8\u5206\u4E0D\u53D7\u5F71\u97FF\u3002</p></div><div class="panel"><h2>\u7B49\u5F85\u89F8\u767C\u7684\u689D\u4EF6\u55AE</h2>' + (waiting.length ? conditionTable(waiting) : empty("\u76EE\u524D\u6C92\u6709\u7B49\u5F85\u89F8\u767C\u7684\u689D\u4EF6\u55AE")) + '<p class="muted">\u64A4\u92B7\u689D\u4EF6\u55AE\u5F8C\u4E0D\u6703\u518D\u89F8\u767C\uFF1B\u82E5\u5DF2\u89F8\u767C\uFF0C\u8ACB\u5728\u4E0A\u65B9\u672A\u6210\u4EA4\u59D4\u8A17\u64A4\u6389\u5269\u9918\u639B\u55AE\u3002</p>' + (ended.length ? "<details><summary>\u5DF2\u7D50\u675F\u7684\u689D\u4EF6\u55AE\uFF08" + ended.length + "\uFF09</summary>" + conditionTable(ended) + "</details>" : "") + '</div><div class="panel"><h2>\u6211\u7684\u6210\u4EA4\u7D00\u9304</h2>' + tradeTable(
    ui.S.myTrades || ui.S.trades.filter((t) => t.buyer === ui.S.u || t.seller === ui.S.u),
    ui.S.u
  ) + "</div>";
}

// ../../../../tmp/exchange-backup-CTaKFr/pages/bank.js
function bankWarning(a) {
  return a.marginCall ? '<div class="panel" style="border:1px solid #edb34c"><strong class="gold">\u26A0 \u9280\u884C\u8FFD\u7E73\uFF1A\u9700\u511F\u9084 ' + fmt(a.marginCall.required) + '</strong><p>\u5269\u9918\u6642\u9593 <span class="countdown" data-end="' + a.marginCall.deadline + '">\u2014</span> \xB7 \u903E\u6642\u81EA\u52D5\u64A4\u55AE\u3001\u4EE5\u73FE\u91D1\u9084\u6B3E\u53CA\u5E73\u5009\u3002</p><button data-bankpage>\u524D\u5F80\u9280\u884C</button></div>' : "";
}
function bankPage(a) {
  if (!a) return empty(ui.S.u ? "\u6B64\u5E33\u865F\u672A\u53C3\u8207\u8A72\u8CFD\u5B63" : "\u8ACB\u5148\u767B\u5165");
  let l = a.creditLoan, rows = [];
  if (l)
    rows.push([
      "\u4FE1\u8CB8",
      fmt(l.principal),
      fmt(l.interest),
      fmt(l.principal + l.interest),
      btn("\u9084\u6B3E", 'data-repay="credit"')
    ]);
  for (let [k, z] of Object.entries(a.financeLoans || {}))
    rows.push([
      "\u878D\u8CC7 \xB7 " + esc(stock(k)?.name || k),
      fmt(z.principal),
      fmt(z.interest),
      fmt(z.principal + z.interest),
      btn("\u9084\u6B3E", 'data-repay="finance" data-loanstock="' + esc(k) + '"')
    ]);
  return bankWarning(a) + '<div class="panel"><h2>\u9280\u884C\u5E33\u6236</h2><div class="triple">' + metric("\u6DE8\u8CC7\u7522", fmt(a.equity)) + metric("\u9280\u884C\u4FDD\u5B88\u6DE8\u8CC7\u7522", fmt(a.safeEquity)) + metric("\u9280\u884C\u8CA0\u50B5", fmt(a.debt || 0)) + metric("\u53EF\u7528\u73FE\u91D1", fmt(a.available)) + metric("\u53EF\u65B0\u589E\u4FE1\u8CB8", fmt(a.creditLimit || 0)) + metric("\u7AF6\u8CFD\u8CC7\u7522", fmt(a.score ?? a.equity)) + metric("\u672C\u5B63\uFF0F\u751F\u6DAF\u7834\u7522", fmt(a.bankruptcies || 0) + " / " + fmt(a.lifetimeBankruptcies || 0)) + '</div></div><div class="panel"><h2>\u4FE1\u7528\u8CB8\u6B3E</h2><p>\u6BCF\u65E5\u5229\u606F 1%\uFF0C\u6309\u6642\u9593\u7D2F\u8A08\u3002\u4E0D\u6307\u5B9A\u7528\u9014\uFF1B\u984D\u5EA6\u70BA\u4FDD\u5B88\u6DE8\u8CC7\u7522\u7684 50% \u6E1B\u65E2\u6709\u4FE1\u8CB8\uFF0C\u4E26\u53D7\u9280\u884C\u8CC7\u91D1\u9650\u5236\u3002</p>' + field("\u501F\u6B3E\u91D1\u984D", num("borrowAmount", Math.min(1e5, Math.max(1, a.creditLimit || 0)))) + '<button class="primary" id="creditBorrow" ' + (a.bankrupt || a.marginCall || !a.creditLimit ? "disabled" : "") + '>\u7533\u8ACB\u4FE1\u8CB8</button></div><div class="panel"><h2>\u80A1\u7968\u878D\u8CC7</h2><p>\u5F9E\u80A1\u7968\u4E0B\u55AE\u5340\u4F7F\u7528\u878D\u8CC7\u8CB7\u5165\uFF0C\u9280\u884C\u8CA0\u64D4\u6210\u4EA4\u91D1\u984D\u7D04\u4E00\u534A\uFF0C\u6BCF\u65E5\u5229\u606F 0.5%\u3002\u8CE3\u51FA\u540C\u6A94\u80A1\u7968\u512A\u5148\u511F\u9084\u878D\u8CC7\u3002\u878D\u8CC7\u9650\u50F9\u55AE\u672A\u6210\u4EA4\u90E8\u5206\u4E0D\u4FDD\u7559\u3002</p><button data-marketpage>\u524D\u5F80\u5E02\u5834</button></div><div class="panel"><h2>\u8CB8\u6B3E\u660E\u7D30</h2>' + (rows.length ? table(["\u985E\u578B", "\u672C\u91D1", "\u5229\u606F", "\u61C9\u9084\u91D1\u984D", "\u64CD\u4F5C"], rows) : empty("\u76EE\u524D\u6C92\u6709\u8CB8\u6B3E")) + '<p class="muted">\u878D\u8CC7\u8CA0\u50B5\u8D85\u904E\u62B5\u62BC\u80A1\u7968\u4FDD\u5B88\u50F9\u503C\u7684 70%\uFF0C\u6216\u4FE1\u8CB8\u8D85\u904E\u4FDD\u5B88\u6DE8\u8CC7\u7522\u7684 75%\uFF0C\u5C07\u767C\u51FA 15 \u5206\u9418\u8FFD\u7E73\u3002</p></div><div class="panel"><h2>\u7834\u7522\u8207\u5FA9\u6D3B</h2><p>\u7834\u7522\u5F8C\u53EF\u4FDD\u7559\u5E33\u865F\u9818\u53D6 100 \u842C\u91CD\u65B0\u958B\u59CB\uFF1B\u6BCF\u6B21\u5FA9\u6D3B\u6CE8\u8CC7\u5C07\u5F9E\u672C\u5B63\u7AF6\u8CFD\u8CC7\u7522\u6263\u9664\uFF0C\u7834\u7522\u6B21\u6578\u6C38\u4E45\u8A18\u9304\u3002</p>' + (a.bankrupt ? '<button class="primary" id="revive">\u5FA9\u6D3B\uFF08100 \u842C\uFF09</button>' : '<button id="declareBankruptcy">\u5BA3\u544A\u7834\u7522\uFF08\u9808\u7B26\u5408\u7834\u7522\u689D\u4EF6\uFF09</button>') + "</div>";
}

// ../../../../tmp/exchange-backup-CTaKFr/pages/portfolio.js
function portfolio(a, publicOnly = false) {
  if (!a) return empty(ui.S.u ? "\u6B64\u5E33\u865F\u672A\u53C3\u8207\u8A72\u8CFD\u5B63" : "\u8ACB\u5148\u767B\u5165");
  return '<div class="panel"><div class="row between"><h2>' + esc(a.name) + " " + (a.title ? '<span class="achievement-title">' + esc(a.title) + "</span>" : "") + " " + (a.bankrupt ? tag("\u5DF2\u7834\u7522") : "") + (a.lifetimeDeliveryDefaults ? " " + tag("\u9055\u7D04\u4EA4\u5272 \xD7" + fmt(a.lifetimeDeliveryDefaults)) : "") + "</h2>" + (publicOnly ? btn("\u2190 \u73A9\u5BB6\u6392\u884C", "data-playerback") : "") + '</div><div class="triple">' + metric("\u6DE8\u8CC7\u7522", fmt(a.equity)) + metric("\u9280\u884C\u8CA0\u50B5", fmt(a.debt || 0)) + metric("\u7AF6\u8CFD\u8CC7\u7522", fmt(a.score ?? a.equity)) + metric("\u672C\u5B63\uFF0F\u751F\u6DAF\u7834\u7522", fmt(a.bankruptcies || 0) + " / " + fmt(a.lifetimeBankruptcies || 0)) + metric("\u672C\u5B63\uFF0F\u751F\u6DAF\u9055\u7D04\u4EA4\u5272", fmt(a.deliveryDefaults || 0) + " / " + fmt(a.lifetimeDeliveryDefaults || 0)) + metric("\u9810\u4F30\u6E05\u7B97\u50F9\u503C", fmt(a.liquid)) + metric("\u73FE\u91D1", fmt(a.cash)) + metric("\u4ECA\u65E5\u7E3D\u640D\u76CA", signed(a.dailyPnl)) + metric("\u4ECA\u65E5\u5DF2\u5BE6\u73FE\u640D\u76CA", signed(a.dailyRealizedPnl)) + metric("\u672A\u5BE6\u73FE\u640D\u76CA", signed(a.unrealizedPnl)) + '</div><p class="muted">\u4ECA\u65E5\u7E3D\u640D\u76CA\uFF1D\u76EE\u524D\u6DE8\u8CC7\u7522\u6E1B\u53BB\u6BCF\u65E5\u671F\u521D\u8CC7\u7522\uFF08\u5FA9\u6D3B\u6CE8\u8CC7\u4E0D\u5217\u70BA\u6536\u76CA\uFF09\uFF0C\u5DF2\u5305\u542B\u6D6E\u52D5\u640D\u76CA\uFF1B\u4ECA\u65E5\u5DF2\u5BE6\u73FE\u640D\u76CA\u70BA\u4ECA\u5929\u5E73\u5009\u7684\u640D\u76CA\u7E3D\u548C\uFF0C\u5176\u4E2D\u90E8\u5206\u53EF\u80FD\u6628\u65E5\u5DF2\u53CD\u6620\u5728\u5E33\u9762\u8CC7\u7522\u3002\u672A\u5BE6\u73FE\u640D\u76CA\u662F\u5C1A\u672A\u5E73\u5009\u7684\u6D6E\u52D5\u640D\u76CA\uFF0C\u6301\u80A1\u63A1\u6700\u65B0\u6210\u4EA4\u50F9\uFF08\u7121\u6210\u4EA4\u63A1\u53C3\u8003\u50F9\uFF09\uFF0C\u7A7A\u55AE\u63A1\u98A8\u96AA\u53C3\u8003\u50F9\u3002\u6E05\u7B97\u4F30\u503C\u4EE5\u53EF\u898B\u8CB7\u8CE3\u639B\u55AE\u8207\u5269\u9918\u7A7A\u55AE\u53C3\u8003\u50F9\u8A08\u7B97\uFF0C\u4E26\u975E\u4FDD\u8B49\u6210\u4EA4\u3002</p></div><div class="panel"><h2>\u6301\u80A1</h2>' + table(
    ["\u80A1\u7968", "\u80A1\u6578", "\u5E73\u5747\u6210\u672C", "\u8A55\u50F9\u50F9", "\u672A\u5BE6\u73FE\u640D\u76CA", "\u9810\u4F30\u7D50\u7B97\u50F9"],
    Object.entries(a.hold).map(([k, q]) => [
      btn(stock(k)?.name || k, 'data-stock="' + k + '"'),
      fmt(q),
      fmt(a.basis?.[k]),
      fmt(a.longPnl?.[k]?.price ?? stock(k)?.last ?? stock(k)?.reference),
      signed(a.longPnl?.[k]?.pnl),
      fmt(stock(k)?.expected)
    ])
  ) + '</div><div class="panel"><h2>\u878D\u5238\u7A7A\u55AE</h2>' + table(
    [
      "\u9078\u624B",
      "\u80A1\u6578",
      "\u5E73\u5747\u7A7A\u55AE\u50F9",
      "\u8A55\u50F9\u50F9",
      "\u672A\u5BE6\u73FE\u640D\u76CA",
      "\u81EA\u6709\u4FDD\u8B49\u91D1",
      "\u9396\u5B9A\u8CE3\u51FA\u6B3E",
      "\u5F37\u5236\u56DE\u88DC\u89F8\u767C\u50F9",
      "\u65E5\u5167\u7121\u5238\uFF0F\u73A9\u5BB6\u501F\u5238",
      "\u72C0\u614B",
      "\u64CD\u4F5C"
    ],
    Object.entries(a.short).map(([k, z]) => [
      btn(stock(k)?.name || k, 'data-stock="' + k + '"'),
      fmt(z.q),
      fmt(z.entry),
      fmt(a.shortPnl?.[k]?.price ?? stock(k)?.riskReference ?? stock(k)?.reference),
      signed(a.shortPnl?.[k]?.pnl),
      fmt(z.collateral),
      fmt(z.proceeds),
      fmt(Math.ceil((z.proceeds + 0.75 * z.collateral) / z.q)),
      fmt(z.naked || 0) + " / " + fmt(Object.values(z.lenders || {}).reduce((n, q) => n + q, 0)),
      z.riskDeadline && !z.forced ? '<strong class="negative">\u8FFD\u7E73 <span data-end="' + z.riskDeadline + '"></span></strong>' : tag(z.forced ? "\u5F37\u5236\u56DE\u88DC" : "\u6301\u6709"),
      publicOnly ? "\u2014" : btn("\u8FFD\u52A0\u4FDD\u8B49\u91D1", 'data-margin="' + k + '"') + (z.naked && !z.forced ? btn("\u501F\u5238\u4EA4\u5272", 'data-borrowstock="' + k + '"') : "")
    ])
  ) + '</div><div class="panel"><h2>\u80A1\u7968\u51FA\u501F</h2><p class="muted">\u9078\u64C7\u9858\u610F\u51FA\u501F\u7684\u975E\u878D\u8CC7\u80A1\u7968\u3002\u6BCF\u65E5\u501F\u5238\u8CBB\u7D04 0.5%\uFF0C\u5BE6\u969B\u501F\u51FA\u5F8C\u4E0D\u80FD\u8CE3\u51FA\uFF0C\u76F4\u5230\u5C0D\u65B9\u56DE\u88DC\u3002\u672A\u51FA\u501F\u7684\u984D\u5EA6\u53EF\u96A8\u6642\u53D6\u6D88\u3002</p>' + table(["\u80A1\u7968", "\u5DF2\u51FA\u501F", "\u9858\u610F\u518D\u51FA\u501F", "\u64CD\u4F5C"], [.../* @__PURE__ */ new Set([...Object.keys(a.hold), ...Object.keys(a.lent || {}), ...Object.keys(a.lendOffer || {})])].map((k) => [
    btn(stock(k)?.name || k, 'data-stock="' + k + '"'),
    fmt(a.lent?.[k] || 0),
    publicOnly ? "\u2014" : fmt(a.lendOffer?.[k] || 0),
    publicOnly ? "\u2014" : btn("\u8A2D\u5B9A\u51FA\u501F", 'data-lendstock="' + k + '"')
  ])) + "</div>" + dailyPanel(a) + '<div class="panel"><h2>\u4EA4\u6613\u7D00\u9304</h2>' + tradeTable(
    a.id === ui.S.u && ui.S.myTrades ? ui.S.myTrades : ui.S.trades.filter((t) => t.buyer === a.id || t.seller === a.id),
    a.id
  ) + "</div>";
}
function dailyPanel(a) {
  let history2 = (a.daily?.history || []).slice().reverse();
  return '<div class="panel"><h2>\u6BCF\u65E5\u640D\u76CA</h2><p class="muted">\u4ECA\u65E5\u6BD4\u8F03\u57FA\u6E96\uFF1A' + fmt(a.dailyBase) + (a.daily?.baseTime ? "\uFF08" + stamp2(a.daily.baseTime) + "\uFF09" : "\uFF08\u65E9\u671F\u8A18\u9304\u672A\u4FDD\u5B58\u57FA\u6E96\u6642\u9593\uFF09") + "\u3002\u7576\u65E5\u9996\u6B21\u958B\u59CB\u8A18\u9304\u6642\uFF0C\u4EE5\u9996\u6B21\u89C0\u5BDF\u5230\u7684\u8CC7\u7522\u70BA\u57FA\u6E96\u3002</p>" + table(
    ["\u65E5\u671F", "\u671F\u521D\u8CC7\u7522", "\u671F\u672B\uFF0F\u76EE\u524D\u8CC7\u7522", "\u7E3D\u640D\u76CA"],
    [
      [esc(a.daily?.date || ui.S.month), fmt(a.dailyBase), fmt(a.equity), signed(a.dailyPnl)],
      ...history2.map((d) => [esc(d.date), fmt(d.base), fmt(d.close), signed(d.pnl)])
    ]
  ) + "</div>";
}

// ../../../../tmp/exchange-backup-CTaKFr/pages/ipo.js
function ipos() {
  if (currentMarket().open === false) return settlementNotice();
  let m = currentMarket(), ongoing = ui.S.ipos.filter(
    (i) => regionOf(i) === ui.marketRegion && ["open", "pending"].includes(i.status)
  ), local = ui.S.stocks.filter((x) => regionOf(x) === ui.marketRegion);
  let possible = ui.S.candidates.filter(
    (c) => regionOf(c) === ui.marketRegion && !local.some((x) => rawName(x) === c.name && ["live", "ipo"].includes(x.status)) && !ongoing.some((x) => rawName(x) === c.name) && c.rank <= (local.some((x) => rawName(x) === c.name && x.status === "delisted") ? 500 : 200) && c.name.toLowerCase().includes(ui.search.toLowerCase())
  );
  let proposeButton = (c, label) => m.fresh ? btn(label, 'data-propose="' + esc(c) + '"') : tag("\u7B49\u5F85\u6700\u65B0\u5FEB\u7167");
  return '<div class="panel"><div class="row between"><h2>' + marketName(ui.marketRegion) + "\u9032\u884C\u4E2D\u7684 IPO</h2><button data-marketback>\u8FD4\u56DE" + marketName(ui.marketRegion) + "\u884C\u60C5</button></div>" + (ongoing.length ? table(
    ["\u9078\u624B", "\u72C0\u614B", "\u8A8D\u8CFC\uFF0F\u767C\u8D77", "\u9810\u4F30\u4E0A\u5E02\u50F9", "\u64CD\u4F5C"],
    ongoing.map((i) => [
      esc(rawName(i)),
      i.status === "open" ? '<span class="countdown" data-end="' + i.end + '">\u2014</span>' : tag("\u7B49\u5F85\u5171\u540C\u767C\u8D77"),
      i.status === "open" ? "\u5E95\u50F9 " + fmt(i.floor) + " \xB7 " + fmt(i.demand) + " / 5,000 \u80A1" : i.votes.length + " / " + (ui.S.test ? 1 : 2) + " \u4EBA",
      i.status === "open" ? '<strong class="gold">' + fmt(i.indicativePrice ?? i.floor) + '</strong><small class="muted"> \xB7 \u9810\u4F30\u6210\u4EA4 ' + fmt(i.indicativeAllocated ?? Math.min(i.demand, 5e3)) + " \u80A1</small>" : "\u2014",
      i.status === "open" ? btn("\u8A8D\u8CFC\uFF0F\u4FEE\u6539", 'data-bid="' + i.id + '"') : proposeButton(rawName(i), "\u5171\u540C\u767C\u8D77")
    ])
  ) : empty("\u76EE\u524D\u6B64\u5E02\u5834\u6C92\u6709\u9032\u884C\u4E2D\u7684\u8A8D\u8CFC")) + '<p class="muted">\u8A8D\u8CFC\u53C3\u8003\u50F9\u4F9D\u5BE6\u969B\u51FA\u50F9\u8207\u8A8D\u8CFC\u91CF\u5373\u6642\u66F4\u65B0\uFF1B\u51FA\u50F9\u4F4E\u65BC\u6700\u7D42\u7D71\u4E00\u6210\u4EA4\u50F9\u5247\u4E0D\u6703\u7372\u914D\u3002\u672A\u8A8D\u8CFC\u4EE5\u4F4E\u5E95\u50F9\u958B\u76E4\uFF0C\u4E0D\u865B\u69CB\u6210\u4EA4\u3002</p></div><div class="panel"><div class="row between"><h2>\u53EF\u767C\u8D77\u4E0A\u5E02</h2><input id="search" type="search" placeholder="\u641C\u5C0B\u540D\u7A31" value="' + esc(ui.search) + '"></div>' + (possible.length ? table(
    ["\u6392\u540D", "\u9078\u624B", "\u6700\u4F4E\u8A8D\u8CFC\u50F9", "\u64CD\u4F5C"],
    possible.map((c) => [
      "#" + c.rank,
      esc(c.name),
      fmt(c.ipoFloor),
      c.ambiguous ? tag("\u540C\u540D\uFF0C\u7981\u6B62\u4E0A\u5E02") : proposeButton(c.name, "\u514D\u8CBB\u767C\u8D77 IPO")
    ])
  ) : empty(m.fresh ? "\u76EE\u524D\u6C92\u6709\u53EF\u767C\u8D77\u4E0A\u5E02\u7684\u9078\u624B" : "\u7B49\u5F85\u672C\u5340\u7B2C\u4E00\u4EFD\u6709\u6548\u6392\u884C\u699C\u5FEB\u7167")) + "</div>";
}

// ../../../../tmp/exchange-backup-CTaKFr/pages/market.js
function market(host, notice2) {
  part(
    host,
    [ui.marketRegion],
    () => '<div data-notice style="display:contents"></div><div class="panel"><div class="row between"><h2>' + marketName(ui.marketRegion) + '\u4E0A\u5E02\u9078\u624B <small data-count></small></h2><div class="row"><button class="primary" data-marketipo>\u524D\u5F80 IPO</button><input id="search" type="search" placeholder="\u641C\u5C0B\u9078\u624B"></div></div>' + table(
      [
        "\u9078\u624B\uFF0F\u6392\u540D",
        "\u4ECA\u65E5\u540D\u6B21\u5347\u964D",
        "\u6700\u65B0\u6210\u4EA4\u50F9",
        "\u4ECA\u65E5\u6F32\u8DCC",
        "\u6700\u4F73\u8CB7\uFF0F\u8CE3\u50F9",
        "\u9810\u4F30\u7D50\u7B97\u50F9",
        "\u6210\u4EA4\u91CF",
        "\u72C0\u614B"
      ],
      []
    ) + empty("\u76EE\u524D\u672C\u5E02\u5834\u6C92\u6709\u7B26\u5408\u689D\u4EF6\u7684\u4E0A\u5E02\u80A1\u7968\u3002\u53EF\u524D\u5F80\u672C\u5E02\u5834 IPO \u767C\u8D77\u9078\u624B\u4E0A\u5E02\u3002") + '<p class="muted">\u80A1\u50F9\u8207\u540D\u6B21\u8B8A\u52D5\u4EE5\u53F0\u5317\u6642\u9593\u96F6\u6642\u524D\u6700\u5F8C\u6210\u4EA4\uFF0F\u6709\u6548\u6392\u540D\u5FEB\u7167\u70BA\u6E96\uFF1B\u6C92\u6709\u53EF\u9760\u6628\u65E5\u8CC7\u6599\u5247\u986F\u793A \u2014\u3002</p></div>'
  );
  part(host.querySelector("[data-notice]"), [notice2], () => notice2);
  const input = host.querySelector("#search");
  if (input.value !== ui.search) input.value = ui.search;
  const query = ui.search.toLowerCase(), m = currentMarket();
  const list = stocks().filter((x) => regionOf(x) === ui.marketRegion && x.name.toLowerCase().includes(query)).sort((a, b) => a.rank - b.rank);
  const count = host.querySelector("[data-count]");
  if (count.textContent !== list.length + " \u6A94") count.textContent = list.length + " \u6A94";
  host.querySelector(".scroll").hidden = !list.length;
  host.querySelector(".blank").hidden = !!list.length;
  keyedRows(
    host.querySelector("tbody"),
    list,
    (x) => x.id,
    (row, x) => {
      part(
        row,
        [x, m.fresh, m.open],
        () => rowHTML([
          btn(rawName(x), 'data-stock="' + x.id + '"') + ' <span class="' + (x.rank <= 50 ? "gold" : "muted") + '">#' + x.rank + "</span>",
          rankMovement(x),
          lastPrice(x),
          priceChange(x),
          fmt(x.book.buy[0]?.price) + " / " + fmt(x.book.sell[0]?.price),
          '<span class="positive">' + fmt(x.expected) + "</span>",
          fmt(x.volume),
          tag(
            x.halt || x.ambiguous ? "\u505C\u724C" : x.absent ? "\u699C\u5916\u89C0\u5BDF" : currentMarket().open === false ? "\u4F11\u5E02" : currentMarket().fresh ? "\u4EA4\u6613\u4E2D" : "\u5FEB\u7167\u5F85\u66F4\u65B0"
          )
        ])
      );
    }
  );
}

// ../../../../tmp/exchange-backup-CTaKFr/components/chart.js
function chart(x) {
  let trades = ui.S.trades.filter((t) => t.k === x.id).slice().reverse();
  if (!trades.length) return empty("\u5C1A\u7121\u6210\u4EA4\uFF0C\u4E0D\u986F\u793A\u865B\u69CB\u8D70\u52E2");
  let prices = trades.map((t) => t.price), min = Math.min(...prices), max = Math.max(...prices), span = Math.max(1, max - min), points = prices.map(
    (p, i) => 25 + i / Math.max(1, prices.length - 1) * 550 + "," + (165 - (p - min) / span * 135)
  ).join(" ");
  return '<svg class="chart" viewBox="0 0 600 190" role="img" aria-label="\u6700\u8FD1\u6210\u4EA4\u50F9\u683C\u8D70\u52E2">' + [30, 75, 120, 165].map((y) => '<line x1="25" x2="575" y1="' + y + '" y2="' + y + '" stroke="#26354a"/>').join("") + '<polyline points="' + points + '" stroke="#39d9ac" fill="none" stroke-width="3"/><text x="25" y="22" fill="#8e9fb4" font-size="12">' + fmt(max) + '</text><text x="25" y="184" fill="#8e9fb4" font-size="12">' + fmt(min) + "</text></svg>";
}

// ../../../../tmp/exchange-backup-CTaKFr/pages/stock.js
function tradingPosition(x) {
  let a = me();
  if (!a) return '<p class="muted">\u767B\u5165\u5F8C\u53EF\u67E5\u770B\u81EA\u5DF1\u7684\u6301\u5009\u3002</p>';
  let hold = a.hold[x.id] || 0, z = a.short[x.id], short = z?.q || 0;
  let orders = ui.S.orders.filter((o) => o.k === x.id);
  let sellLocked = orders.filter((o) => o.side === "sell" && o.kind !== "short").reduce((n, o) => n + o.q, 0), coverLocked = orders.filter((o) => o.kind === "cover").reduce((n, o) => n + o.q, 0);
  return '<div class="panel" style="padding:12px;margin:12px 0;background:#0f1926"><div class="row between"><strong>\u6211\u7684\u6301\u5009</strong><small>\u53EF\u7528\u8CC7\u91D1 ' + fmt(a.available) + '</small></div><div class="row between" style="margin-top:8px"><span>\u6301\u80A1 <strong>' + fmt(hold) + " \u80A1</strong></span><span>\u53EF\u8CE3 " + fmt(Math.max(0, hold - sellLocked)) + " \u80A1</span></div>" + (hold ? "<small>\u5747\u50F9 " + fmt(a.basis?.[x.id]) + " \xB7 \u672A\u5BE6\u73FE\u640D\u76CA " + signed(a.longPnl?.[x.id]?.pnl) + "</small>" : "") + '<div class="row between" style="margin-top:8px"><span>\u653E\u7A7A <strong>' + fmt(short) + " \u80A1</strong></span><span>\u53EF\u56DE\u88DC " + fmt(Math.max(0, short - coverLocked)) + " \u80A1</span></div>" + (short ? "<small>\u5747\u50F9 " + fmt(z.entry) + (z.naked ? " \xB7 \u65E5\u5167\u7121\u5238 " + fmt(z.naked) + " \u80A1" : "") + " \xB7 \u672A\u5BE6\u73FE\u640D\u76CA " + signed(a.shortPnl?.[x.id]?.pnl) + " \xB7 \u5F37\u5236\u56DE\u88DC\u89F8\u767C\u50F9 " + fmt(Math.ceil((z.proceeds + 0.75 * z.collateral) / z.q)) + (z.riskDeadline ? ' \xB7 <strong class="negative">\u8FFD\u7E73\u5269\u9918 <span data-end="' + z.riskDeadline + '"></span></strong>' : "") + "</small>" : "") + "</div>";
}
function detail(host, x, notice2) {
  const open = currentMarket().open !== false;
  if (!x || !open) {
    part(
      host,
      [x, notice2, ui.S.trades],
      () => !x ? empty("\u80A1\u7968\u4E0D\u5B58\u5728") : notice2 + '<div class="panel">' + btn("\u2190 \u5E02\u5834\u884C\u60C5", "data-back") + "<h2>" + esc(x.name) + " #" + x.rank + "</h2><p>\u6700\u7D42\u540D\u6B21\u8207\u6301\u5009\u5DF2\u51CD\u7D50\uFF1B\u9810\u4F30\u7D50\u7B97\u50F9 " + fmt(x.expected) + "</p>" + chart(x) + "</div>"
    );
    return;
  }
  part(
    host,
    [x.id],
    () => '<div data-notice style="display:contents"></div><div class="row" data-heading></div><div class="grid" style="margin-top:15px"><div><div class="panel"><div data-price style="display:contents"></div><div data-chart style="display:contents"></div></div><div class="panel"><h2>\u59D4\u8A17\u7C3F</h2><div data-book style="display:contents"></div></div><div class="panel stock-news"><h2>\u6700\u65B0\u6D88\u606F</h2><small>\u80A1\u6771\u767C\u5E03\u7684\u904A\u6232\u5167\u6D88\u606F\uFF0C\u975E\u5B98\u65B9\u516C\u544A\uFF1B\u8EAB\u5206\u4F9D\u767C\u6587\u6642\u6301\u80A1\u6C7A\u5B9A\u3002</small><div data-news-compose></div><div data-news-list></div></div></div><div><div class="panel"><h2>\u4E0B\u55AE</h2><small data-supply></small><div data-position style="display:contents"></div>' + field(
      "\u64CD\u4F5C",
      '<select id="side"><option value="buy">\u8CB7\u5165</option><option value="sell">\u8CE3\u51FA</option><option value="short">\u878D\u5238\u653E\u7A7A</option><option value="intraday">\u7121\u5238\u7576\u6C96\u653E\u7A7A</option><option value="cover">\u878D\u5238\u56DE\u88DC</option></select>'
    ) + field(
      "\u59D4\u8A17\u65B9\u5F0F",
      '<select id="type"><option value="limit">\u9650\u50F9\u55AE</option><option value="market">\u5E02\u50F9\u55AE</option></select>'
    ) + field("\u59D4\u8A17\u50F9\u683C", num("price", x.book.sell[0]?.price || x.reference)) + field("\u80A1\u6578", num("q", 10)) + '<button class="primary max" id="trade">\u9001\u51FA\u59D4\u8A17</button><button class="max" id="financeTrade" style="margin-top:8px">\u878D\u8CC7\u8CB7\u5165\uFF08\u81EA\u5099\u7D04\u4E00\u534A\uFF09</button><p class="muted" id="estimate">\u4EE5\u73FE\u6709\u639B\u55AE\u70BA\u6E96\uFF0C\u672A\u5FC5\u5168\u90E8\u6210\u4EA4\u3002</p><details><summary>\u9032\u968E\u4EA4\u6613\u529F\u80FD</summary>' + field(
      "\u689D\u4EF6",
      '<select id="trigger"><option value="above">\u6700\u65B0\u6210\u4EA4\u50F9 \u2265</option><option value="below">\u6700\u65B0\u6210\u4EA4\u50F9 \u2264</option><option value="rankup">\u6392\u540D\u9032\u5165\u524D</option><option value="rankdown">\u6392\u540D\u8DCC\u51FA</option></select>'
    ) + field("\u89F8\u767C\u6578\u503C", num("target", 50)) + '<button id="condition">\u5EFA\u7ACB\u689D\u4EF6\u55AE</button><p class="muted">\u89F8\u767C\u6642\u624D\u6AA2\u67E5\u8CC7\u91D1\u53CA\u6301\u80A1\uFF0C\u4E0D\u4FDD\u8B49\u6210\u4EA4\u3002</p></details></div><div class="panel"><h2>\u7210\u77F3\u80A1\u5E02\u5206\u6790\u5E2B\u9EA5\u65AF</h2><p class="muted">\u5047\u8A2D\u73FE\u5728\u7D50\u7B97\uFF0C\u53EA\u6539\u8B8A\u6B64\u9078\u624B\u7684\u540D\u6B21\u3002</p><div class="row between"><span>\u5047\u8A2D\u6700\u7D42\u6392\u540D</span><strong id="maxrank">#' + x.rank + '</strong></div><input id="maxrange" type="range" min="1" max="2001" value="' + Math.min(2001, x.rank) + '"><div class="row">' + [1, 10, 50, 51, 100, 200, 500, 2001].map((r) => btn(r === 2001 ? "\u699C\u5916" : "#" + r, 'data-rank="' + r + '"')).join("") + '</div><p><small>\u9810\u4F30\u6BCF\u80A1\u7D50\u7B97\u50F9</small><br><strong class="big positive" id="maxprice">\u2014</strong></p><div class="muted" id="maxprofit">\u2014</div></div></div></div><div class="panel"><h2>\u6700\u8FD1\u6210\u4EA4</h2><div data-recent style="display:contents"></div></div>'
  );
  const slot = (name2) => host.querySelector("[data-" + name2 + "]");
  part(slot("notice"), [notice2], () => notice2);
  part(
    slot("heading"),
    [x.rank, x.name, x.rankChange, x.previousRank],
    () => btn("\u2190 \u5E02\u5834\u884C\u60C5", "data-back") + '<span class="tag">#' + x.rank + "</span>" + rankMovement(x) + '<h2 style="margin:0">' + esc(x.name) + "</h2>"
  );
  part(
    slot("price"),
    [x.last, x.dailyChange, x.dailyChangePct, x.previousClose, x.reference, x.riskReference, x.priceLimit],
    () => '<div class="row between"><div><small>\u6700\u65B0\u6210\u4EA4\u50F9</small><div class="big">' + lastPrice(x) + "</div><div>" + priceChange(x) + " <small>\u6628\u6536 " + fmt(x.previousClose) + '</small></div></div><div><small>\u9020\u5E02\u53C3\u8003\u50F9</small><div class="big">' + fmt(x.reference) + '</div></div><div><small>\u98A8\u96AA\u53C3\u8003\u50F9</small><div class="big">' + fmt(x.riskReference ?? x.reference) + "</div></div></div>" + (x.priceLimit ? '<div class="row between"><span class="negative">\u8DCC\u505C ' + fmt(x.priceLimit.lower) + "</span><small>\u4ECA\u65E5\u57FA\u6E96 " + fmt(x.priceLimit.base) + '</small><span class="positive">\u6F32\u505C ' + fmt(x.priceLimit.upper) + "</span></div>" : "<small>\u672A\u9650\u5236\u6F32\u8DCC\u5E45</small>") + "<h3>\u6700\u8FD1\u6210\u4EA4\u8D70\u52E2</h3>"
  );
  part(slot("chart"), [ui.S.trades, x.id], () => chart(x));
  part(
    slot("book"),
    [x.book],
    () => table(
      ["\u8CE3\u50F9", "\u6578\u91CF", "\u8CB7\u50F9", "\u6578\u91CF"],
      Array.from({ length: 5 }, (_, i) => [
        '<span class="negative">' + fmt(x.book.sell[i]?.price) + "</span>",
        fmt(x.book.sell[i]?.q),
        '<span class="positive">' + fmt(x.book.buy[i]?.price) + "</span>",
        fmt(x.book.buy[i]?.q)
      ])
    )
  );
  const shares = me()?.hold?.[x.id] || 0;
  const canPost = !!me() && !me().bankrupt && shares >= 10 && x.status === "live" && !ui.S.paused;
  part(slot("news-compose"), [canPost, !!me(), ui.S.paused], () => canPost ? '<label class="field">\u767C\u5E03\u6D88\u606F<textarea id="stockNewsText" rows="3" maxlength="280" placeholder="\u5206\u4EAB\u9078\u624B\u8FD1\u6CC1\u3001\u80A1\u50F9\u89C0\u5BDF\u6216\u80A1\u6771\u770B\u6CD5"></textarea></label><button class="primary" id="postStockNews">\u767C\u5E03\u6D88\u606F</button><small> \u6BCF\u5206\u9418\u4E00\u5247\uFF0C\u6700\u591A 280 \u5B57\u3002</small>' : '<p class="muted">' + (ui.S.paused ? "\u4EA4\u6613\u6240\u66AB\u505C\u670D\u52D9\u3002" : !me() ? "\u767B\u5165\u4E26\u6301\u6709\u672C\u80A1\u81F3\u5C11 10 \u80A1\uFF0C\u5373\u53EF\u767C\u5E03\u6D88\u606F\u3002" : "\u6301\u6709\u672C\u80A1\u81F3\u5C11 10 \u80A1\uFF0C\u5373\u53EF\u767C\u5E03\u6D88\u606F\u3002") + "</p>");
  part(slot("news-list"), [x.news], () => (x.news || []).length ? '<div class="news-list">' + x.news.map((n) => '<article class="news-item"><div class="row between"><strong><span class="news-role">' + esc(n.role) + "</span> " + esc(n.name) + "</strong><small>" + esc(stamp2(n.t)) + "</small></div><p>" + esc(n.text) + "</p><small>\u767C\u6587\u6642\u6301\u80A1 " + fmt(n.shares) + " \u80A1</small></article>").join("") + "</div>" : '<p class="muted">\u76EE\u524D\u9084\u6C92\u6709\u6D88\u606F\u3002</p>');
  part(
    slot("supply"),
    [x.inventory, x.loaned, x.borrowLimit, x.borrowAvailable, x.makerLoaned, x.intradayUnlimited, x.intradayAvailable, x.playerLendAvailable],
    () => "\u5BE6\u969B\u5EAB\u5B58 " + fmt(x.inventory) + " \u80A1 \xB7 \u5DF2\u501F\u51FA " + fmt(x.makerLoaned ?? x.loaned) + " \u80A1\uFF0F\u4E0A\u9650 " + fmt(x.borrowLimit) + " \u80A1 \xB7 \u53EF\u65B0\u589E\u501F\u5238 " + fmt(x.borrowAvailable) + " \u80A1 \xB7 \u73A9\u5BB6\u9858\u51FA\u501F " + fmt(x.playerLendAvailable || 0) + " \u80A1 \xB7 " + (x.intradayUnlimited ? "\u7121\u5238\u7576\u6C96\u4E0D\u9650\u91CF" : "\u7121\u5238\u7576\u6C96\u53EF\u7528 " + fmt(x.intradayAvailable) + " \u80A1") + "\uFF5C\u514D\u624B\u7E8C\u8CBB"
  );
  part(slot("position"), [me(), ui.S.orders, x.id, x.reference, x.borrowAvailable], () => tradingPosition(x));
  part(
    slot("recent"),
    [ui.S.trades, ui.S.accounts, x.name],
    () => tradeTable(ui.S.trades.filter((t) => t.k === x.id))
  );
}
function qfix() {
  if ($("price")) $("price").disabled = $("type").value === "market";
}
function preview() {
  if (!$("estimate")) return;
  let x = stock(ui.selected), side = $("side").value, type = $("type").value;
  qfix();
  if ($("financeTrade")) {
    $("financeTrade").hidden = side !== "buy";
    $("financeTrade").disabled = !me() || !!me().marginCall || me().bankrupt;
  }
  const isShort = side === "short" || side === "intraday";
  let q = Math.max(0, +$("q").value || 0), price = +$("price").value || 0;
  const a = me();
  const locked = ui.S.orders.filter((o) => o.k === x.id);
  const shares = side === "intraday" ? x.borrowAvailable > 0 ? 0 : x.intradayUnlimited ? Infinity : x.intradayAvailable ?? 0 : side === "short" ? x.borrowAvailable ?? x.inventory : side === "sell" && a ? Math.max(0, (a.hold[x.id] || 0) - locked.filter((o) => o.side === "sell" && o.kind !== "short").reduce((n, o) => n + o.q, 0)) : side === "cover" && a ? Math.max(0, (a.short[x.id]?.q || 0) - locked.filter((o) => o.kind === "cover").reduce((n, o) => n + o.q, 0)) : Infinity;
  const cash = (isShort || side === "buy") && a ? Math.max(0, a.available) : Infinity;
  const limitMax = Math.min(shares, (isShort || side === "buy") && a && price > 0 ? Math.floor(cash / price) : Infinity);
  let left = Math.min(q, shares), total = 0, filled = 0;
  let book = x.book[side === "buy" || side === "cover" ? "sell" : "buy"];
  for (let o of book) {
    if (type === "limit" && (["buy", "cover"].includes(side) ? o.price > price : o.price < price))
      break;
    let n = Math.min(left, o.q, Math.floor(Math.max(0, cash - total) / o.price));
    total += n * o.price;
    left -= n;
    filled += n;
    if (!left) break;
  }
  $("estimate").textContent = "\u4F9D\u53EF\u898B\u639B\u55AE\u4F30\u8A08\u53EF\u6210\u4EA4 " + fmt(filled) + " \u80A1\uFF0C\u91D1\u984D " + fmt(total) + "\uFF0C\u5747\u50F9 " + fmt(filled ? total / filled : null) + "\u3002" + (type === "limit" && Number.isFinite(limitMax) ? "\u76EE\u524D\u6700\u591A\u53EF\u59D4\u8A17 " + fmt(limitMax) + " \u80A1\u3002" : "") + (side === "intraday" ? "\u5348\u591C\u524D\u9808\u56DE\u88DC\u6216\u501F\u5230\u73A9\u5BB6\u5238\uFF0C\u5426\u5247\u8A18\u9055\u7D04\u4EA4\u5272\u4E26\u5F37\u5236\u56DE\u88DC\u3002" : side === "short" ? "\u5E02\u50F9\u653E\u7A7A\u53EF\u90E8\u5206\u6210\u4EA4\uFF0C\u672A\u6210\u4EA4\u9918\u91CF\u53D6\u6D88\uFF1B\u9650\u50F9\u653E\u7A7A\u53EF\u7B49\u5F85\u8CB7\u65B9\uFF0C\u9808\u4FDD\u7559\u540C\u984D\u81EA\u6709\u8CC7\u91D1\u3002" : "\u5E02\u50F9\u672A\u6210\u4EA4\u9918\u91CF\u53D6\u6D88\uFF0C\u9650\u50F9\u53EF\u7E7C\u7E8C\u639B\u55AE\uFF1B\u672A\u6263\u9664\u81EA\u5DF1\u7684\u639B\u55AE\uFF0C\u5BE6\u969B\u4EE5\u64AE\u5408\u7D50\u679C\u70BA\u6E96\u3002");
}
function maxCalc() {
  let el = $("maxrange");
  if (!el) return;
  let x = stock(ui.selected), r = +el.value;
  let holdings = (k) => ui.S.users.reduce((n, a) => n + (a.hold[k] || 0), 0);
  let denominator = stocks().reduce(
    (n, y) => n + holdings(y.id) * (y.id === x.id ? r <= 2e3 ? w(r) : 0 : y.absent || y.ambiguous ? 0 : w(y.rank)),
    0
  );
  let weight = r <= 2e3 ? w(r) : 0;
  let v = weight ? Math.min(ui.S.settlementCap ?? 1500, ui.S.pool / (denominator || weight)) * weight : 0;
  $("maxrank").textContent = r === 2001 ? "\u699C\u5916" : "#" + r;
  $("maxprice").textContent = fmt(v);
  $("maxprofit").textContent = "\u6301\u6709 " + fmt(me()?.hold[x.id] || 0) + " \u80A1\uFF0C\u9810\u4F30\u6536\u5165 " + fmt(v * (me()?.hold[x.id] || 0)) + "\uFF1B" + (r <= 50 ? "\u524D50\u540D\u4E09\u500D\u52A0\u6210" : "\u672A\u53D6\u5F97\u524D50\u52A0\u6210") + (x.last ? "\uFF1B\u76F8\u5C0D\u6700\u65B0\u6210\u4EA4\u50F9 " + fmt((v / x.last - 1) * 100) + "%" : "");
}

// ../../../../tmp/exchange-backup-CTaKFr/render.js
var screenKey;
function render() {
  if (!ui.S) return;
  let a = me(), m = currentMarket();
  let bar = $("seasonbar");
  if (ui.S.seasons) {
    bar.hidden = false;
    let meta = ui.S.seasons;
    part(bar, [meta, ui.seasonChoice, ui.S.month, ui.S.test, ui.S.cutoff], () => {
      let opts = '<option value="auto"' + (ui.seasonChoice === "auto" ? " selected" : "") + ">\u4F9D\u5E02\u5834\u81EA\u52D5\u5207\u63DB\u8CFD\u5B63</option>" + meta.active.map(
        (x) => '<option value="' + esc(x.month) + '"' + (ui.seasonChoice === x.month ? " selected" : "") + ">" + esc(x.month) + (x.month === meta.current ? " \u65B0\u8CFD\u5B63" : " \u4E0A\u4E00\u8CFD\u5B63") + "</option>"
      ).join("");
      return '<div class="row between"><label class="row">\u8CC7\u7522\u5E33\u672C <select id="seasonSelect">' + opts + "</select></label><strong>\u76EE\u524D\u67E5\u770B " + esc(ui.S.month) + ' \u8CFD\u5B63</strong></div><p class="muted">\u4E9E\u80A1 00:00 \xB7 \u6B50\u80A1 07:00 \xB7 \u7F8E\u80A1 16:00\uFF08\u53F0\u7063\u6642\u9593\uFF09\uFF1B\u65B0\u820A\u8CFD\u5B63\u8CC7\u7522\u5B8C\u5168\u7368\u7ACB\u3002\u5168\u5B63\u6700\u7D42\u7D50\u7B97\uFF1A' + stamp2(ui.S.cutoff) + (ui.S.test ? "\uFF1B\u6E2C\u8A66\u7D50\u679C\u4FDD\u7559\u81F3 " + stamp2(meta.testPurgeAt) : "") + "</p>" + meta.active.filter((x) => x.settlementError).map((x) => '<p class="gold">' + esc(x.month + " " + x.settlementError) + "</p>").join("");
    });
  }
  $("season").textContent = marketName(ui.marketRegion) + " \xB7 " + ui.S.month + " \xB7 " + (ui.S.test ? "\u6E2C\u8A66\u8CFD\u5B63" : "\u6B63\u5F0F\u8CFD\u5B63");
  $("status").textContent = (ui.S.replicationRole === "standby" ? "\u5099\u63F4\u5F85\u547D\u30FB\u540C\u6B65\u4E2D" : ui.S.paused || ui.S.settled || m.open === false ? "\u4F11\u5E02" : "\u25CF \u5E02\u5834\u958B\u653E") + (ui.S.publicSnapshotAt ? " \xB7 \u5171\u4EAB\u884C\u60C5 " + stamp2(ui.S.publicSnapshotAt) + "\uFF08\u59D4\u8A17\u8ACB\u4EE5\u4EA4\u6613\u6240\u5373\u6642\u7D50\u679C\u70BA\u6E96\uFF09" : "") + (m.convergence > 0 && m.open ? " \xB7 \u7D50\u7B97\u65E5" : "") + (a?.bankrupt ? " \xB7 \u5DF2\u7834\u7522\uFF0C\u8ACB\u524D\u5F80\u9280\u884C\u5FA9\u6D3B" : a?.marginCall ? " \xB7 \u26A0 \u9280\u884C\u8FFD\u7E73\u4E2D" : "") + " | " + marketName(ui.marketRegion) + "\u5FEB\u7167 " + (m.source ? stamp2(m.source.end) : "\u7B49\u5F85\u4E2D") + (!m.fresh && m.open !== false ? " \xB7 \u8CC7\u6599\u7B49\u5F85\u66F4\u65B0" : "") + (m.open === false && ui.S.now >= m.cutoff ? " \xB7 \u6392\u540D\u51CD\u7D50" : "") + (m.error ? " \xB7 " + m.error : "") + (ui.S.error && ui.S.error !== m.error && ui.S.error.includes("\u7F3A\u6700\u7D42\u5FEB\u7167") ? " \xB7 " + ui.S.error : "");
  $("account").textContent = ui.S.u ? (ui.S.accounts[ui.S.u] || "\u5E33\u865F") + " \u25BE" : "\u767B\u5165 / \u8A3B\u518A";
  part(
    $("metrics"),
    [a?.equity, a?.available, a?.dailyPnl, a?.dailyBase, a?.unrealizedPnl],
    () => metric("\u6211\u7684\u6DE8\u8CC7\u7522", fmt(a?.equity)) + metric("\u53EF\u7528\u73FE\u91D1", fmt(a?.available)) + metric(
      "\u4ECA\u65E5\u7E3D\u640D\u76CA",
      signed(a?.dailyPnl) + (a?.dailyBase > 0 ? " <small>(" + signed(a.dailyPnl / a.dailyBase * 100) + "%)</small>" : "")
    ) + metric("\u672A\u5BE6\u73FE\u640D\u76CA", signed(a?.unrealizedPnl))
  );
  $("title").textContent = {
    market: marketName(ui.marketRegion) + "\u5E02\u5834\u884C\u60C5",
    ipo: marketName(ui.marketRegion) + "\u65B0\u80A1\u8A8D\u8CFC IPO",
    portfolio: "\u6211\u7684\u8CC7\u7522",
    bank: "\u9280\u884C",
    orders: "\u59D4\u8A17",
    players: "\u73A9\u5BB6\u6392\u884C",
    achievements: "\u6210\u5C31\u8207\u7A31\u865F",
    history: "\u6B77\u53F2\u8CFD\u5B63"
  }[ui.page];
  document.querySelectorAll("nav button").forEach((b) => {
    b.classList.toggle(
      "active",
      b.dataset.region ? b.dataset.region === ui.marketRegion && (ui.page === "market" || ui.page === "ipo") : b.dataset.page === ui.page
    );
    if (b.dataset.page === "ipo") b.textContent = marketName(ui.marketRegion) + " IPO";
    if (b.dataset.page === "orders")
      b.textContent = "\u59D4\u8A17" + (ui.S.orders.length ? " (" + ui.S.orders.length + ")" : "");
  });
  const state = ui.S;
  const key = JSON.stringify([
    state.month,
    state.u,
    ui.page,
    ui.selected,
    ui.player,
    ui.marketRegion
  ]);
  const content = $("content");
  if (screenKey !== key) {
    content.innerHTML = '<div data-warning style="display:contents"></div><div data-page-body style="display:contents"></div>';
    screenKey = key;
  }
  const host = content.lastElementChild;
  part(
    content.firstElementChild,
    [a?.marginCall],
    () => a?.marginCall && ui.page !== "bank" ? bankWarning(a) : ""
  );
  switch (ui.page) {
    case "market":
      if (ui.selected) {
        detail(host, stock(ui.selected), settlementNotice());
        if ($("side")) {
          maxCalc();
          preview();
        }
      } else market(host, settlementNotice());
      break;
    case "players":
      if (!ui.player) {
        players(host);
        break;
      }
      part(
        host,
        [state.users, state.stocks, state.accounts, state.trades, state.myTrades],
        () => portfolio(
          state.users.find((x) => x.id === ui.player),
          true
        )
      );
      break;
    case "ipo":
      part(
        host,
        [
          state.ipos,
          state.stocks,
          state.candidates,
          state.test,
          ui.search,
          m.open,
          m.fresh,
          settlementNotice()
        ],
        ipos
      );
      break;
    case "bank":
      part(host, [a, state.stocks], () => bankPage(a));
      break;
    case "orders":
      part(
        host,
        [
          a,
          state.orders,
          state.conditions,
          state.stocks,
          state.accounts,
          state.myTrades,
          state.trades
        ],
        ordersPage
      );
      break;
    case "portfolio":
      part(
        host,
        [a, state.stocks, state.accounts, state.trades, state.myTrades],
        () => portfolio(a)
      );
      break;
    case "achievements":
      part(
        host,
        [
          !!a,
          state.achievements,
          state.activeTitle,
          ui.achievementCategory,
          ui.achievementFilter,
          ui.achievementSearch,
          ui.showInactiveAchievements
        ],
        () => achievementPage(a)
      );
      break;
    default:
      part(host, [state.accounts, state.history, state.seasons, ...ui.openHistoryMonths], history);
  }
  updateClock();
}

// ../../../../tmp/exchange-backup-CTaKFr/core/api.js
var BACKUP_API = String(window.BACKUP_API_URL || "").replace(/\/$/, "");
var backupToken = () => sessionStorage.getItem("hearthstone_backup_session") || "";
async function api(route, data, admin = false) {
  if (!BACKUP_API) {
    $("backupStatus").textContent = "\u7B49\u5F85\u7BA1\u7406\u54E1\u8A2D\u5B9A\u7368\u7ACB\u8CC7\u6599\u5EAB\u3002\u539F\u4EA4\u6613\u6240\u8CC7\u6599\u4E0D\u6703\u88AB\u91CD\u7F6E\u3002";
    throw Error("\u5099\u63F4\u5F8C\u7AEF\u5C1A\u672A\u8A2D\u5B9A");
  }
  let r = await fetch(BACKUP_API + "/api/" + route, { method: data === void 0 ? "GET" : "POST", credentials: "omit", headers: { ...data !== void 0 ? { "content-type": "application/json" } : {}, ...backupToken() ? { "x-exchange-session": backupToken() } : {}, ...admin ? { "x-admin-key": ui.adminKey } : {} }, ...data !== void 0 ? { body: JSON.stringify({ ...data, season: ui.S?.month }) } : {} });
  let j;
  try {
    j = await r.json();
  } catch {
    throw Error("\u5099\u63F4\u670D\u52D9\u56DE\u50B3\u7570\u5E38\uFF08HTTP " + r.status + "\uFF09");
  }
  if (!r.ok) {
    if (route.startsWith("state")) $("backupStatus").textContent = j.error || "\u5099\u63F4\u670D\u52D9\u7121\u6CD5\u9023\u7DDA";
    throw Error(j.error || "HTTP " + r.status);
  }
  if (j.backupSession) {
    sessionStorage.setItem("hearthstone_backup_session", j.backupSession);
    delete j.backupSession;
  }
  if (route === "logout") sessionStorage.removeItem("hearthstone_backup_session");
  if (route.startsWith("state")) $("backupStatus").textContent = (j.backupEnabled ? "\u4EA4\u6613\u958B\u653E" : "\u5F85\u547D\u6A21\u5F0F\uFF1A\u4E0D\u53EF\u4EA4\u6613") + " \xB7 " + (j.backupMode === "isolated" ? "\u7368\u7ACB\u7DCA\u6025\u5E33\u672C\uFF0C\u4E0D\u6703\u5408\u4F75\u539F\u7AD9" : "\u79FB\u8F49\u5E33\u672C\uFF0C\u539F\u7AD9\u4E0D\u5F97\u540C\u6642\u4EA4\u6613") + (j.backupLastSync ? " \xB7 \u6700\u8FD1\u540C\u6B65 " + stamp2(j.backupLastSync) : "");
  return j;
}

// ../../../../tmp/exchange-backup-CTaKFr/components/notice.js
var notice = (m, kind = "info") => {
  $("alert").hidden = false;
  $("alert").dataset.kind = kind;
  $("alerttext").textContent = m;
  clearTimeout(ui.noticeTimer);
  ui.noticeTimer = setTimeout(() => $("alert").hidden = true, kind === "error" ? 14e3 : 9e3);
};
$("alertclose").onclick = () => {
  $("alert").hidden = true;
  clearTimeout(ui.noticeTimer);
};

// ../../../../tmp/exchange-backup-CTaKFr/core/refresh.js
var seenTrade = 0;
var seenConditions = /* @__PURE__ */ new Map();
var seenUser = null;
var seenMonth = null;
var refreshSeq = 0;
function fillNotices(d, silent) {
  let own = d.myTrades || d.trades.filter((t) => t.buyer === d.u || t.seller === d.u), same = seenUser === d.u && seenMonth === d.month;
  let next = own.reduce((n, t) => Math.max(n, Number(t.id)), 0);
  if (same && d.u && !silent) {
    let latest = own.filter((t) => Number(t.id) > seenTrade);
    let failed = d.conditions.filter(
      (c) => c.status === "failed" && seenConditions.get(c.id) === "waiting"
    );
    if (latest.length) {
      let qty = latest.reduce((n, t) => n + t.q, 0), names = [...new Set(latest.map((t) => d.stocks.find((s) => s.id === t.k)?.name || t.k))];
      notice(
        "\u59D4\u8A17\u6210\u4EA4\uFF5C" + names.join("\u3001") + "\uFF0C\u5171 " + qty + " \u80A1\uFF08" + latest.length + " \u7B46\uFF09",
        "success"
      );
    }
    if (failed.length)
      notice("\u689D\u4EF6\u55AE\u672A\u6210\u4EA4\uFF5C" + failed.map((c) => c.error || "\u59D4\u8A17\u5931\u6557").join("\u3001"), "error");
  }
  seenUser = d.u;
  seenMonth = d.month;
  seenTrade = same ? Math.max(seenTrade, next) : next;
  seenConditions = new Map(d.conditions.map((c) => [c.id, c.status]));
}
var POLL_MS = 18e4;
var MAX_POLL_MS = 3e5;
var refreshInFlight = 0;
var lastRefreshAttempt = 0;
var nextPollMs = POLL_MS;
async function refresh(force = false, silent = false) {
  if (!force && (ui.busy || refreshInFlight || document.hidden || Date.now() - lastRefreshAttempt < nextPollMs))
    return;
  let seq = ++refreshSeq;
  refreshInFlight++;
  lastRefreshAttempt = Date.now();
  try {
    let d = !force && await readPublicSnapshot(ui) || await api(
      "state?" + (ui.seasonChoice === "auto" ? "region=" + ui.marketRegion : "season=" + encodeURIComponent(ui.seasonChoice))
    );
    if (seq !== refreshSeq) return;
    nextPollMs = POLL_MS;
    if (ui.seasonChoice !== "auto" && d.seasons && !d.seasons.active.some((x) => x.month === ui.seasonChoice))
      ui.seasonChoice = "auto";
    const identityChanged = ui.S && (ui.S.month !== d.month || ui.S.u !== d.u);
    if (identityChanged) {
      ui.selected = null;
      ui.player = null;
      if ($("dialog").open) $("dialog").close();
    }
    fillNotices(d, silent);
    ui.S = shareData(ui.S, d);
    let bidButton = $("dialog").open && $("modal").querySelector("[data-sendbid]"), ipoCurrent = bidButton && ui.S.ipos.find((i) => i.id === bidButton.dataset.sendbid);
    if (ipoCurrent && $("ipoIndicative"))
      $("ipoIndicative").innerHTML = '\u76EE\u524D\u9810\u4F30\u4E0A\u5E02\u50F9 <strong class="gold">' + fmt(ipoCurrent.indicativePrice ?? ipoCurrent.floor) + "</strong> \xB7 \u5DF2\u8A8D\u8CFC " + fmt(ipoCurrent.demand) + " / 5,000 \u80A1";
    if (force || identityChanged || ui.page === "market" || !$("content").contains(document.activeElement) || document.activeElement.tagName === "BUTTON")
      render();
    else updateClock();
  } catch (e) {
    if (seq === refreshSeq) {
      nextPollMs = Math.min(MAX_POLL_MS, nextPollMs * 2);
      notice("\u7121\u6CD5\u9023\u7DDA\uFF1A" + e.message, "error");
    }
  } finally {
    refreshInFlight--;
  }
}

// ../../../../tmp/exchange-backup-CTaKFr/actions/submit.js
async function action(route, data, admin = false) {
  if (ui.busy) return;
  ui.busy = true;
  try {
    let j = await api(route, data, admin);
    await refresh(true, true);
    if (j.filled === void 0)
      notice(
        route === "stock-news" ? "\u6D88\u606F\u5DF2\u767C\u5E03" : route === "amend-condition" ? "\u689D\u4EF6\u55AE\u5DF2\u4FEE\u6539" : route === "cancel-condition" ? "\u689D\u4EF6\u55AE\u5DF2\u64A4\u92B7" : route === "cancel" ? "\u59D4\u8A17\u5DF2\u64A4\u92B7" : "\u64CD\u4F5C\u5B8C\u6210",
        "success"
      );
    else {
      let label = orderLabel({
        side: route === "short" ? "short" : route === "cover" ? "cover" : route === "finance-buy" ? "finance" : data.side
      }), n = stock(data.k)?.name || "\u80A1\u7968";
      let parts = [j.filled > 0 ? "\u5DF2\u6210\u4EA4 " + j.filled + " \u80A1" : "\u5C1A\u672A\u6210\u4EA4"];
      if (j.remaining) parts.push("\u5DF2\u639B\u55AE " + j.remaining + " \u80A1");
      if (j.cancelled) parts.push("\u672A\u6210\u4EA4\u53D6\u6D88 " + j.cancelled + " \u80A1");
      notice(
        (route === "amend" ? "\u6539\u55AE\u5B8C\u6210\uFF5C" : "") + n + " \xB7 " + label + "\uFF5C" + parts.join("\uFF0C"),
        j.filled > 0 ? "success" : j.remaining ? "pending" : "error"
      );
    }
    return j;
  } catch (e) {
    notice("\u64CD\u4F5C\u5931\u6557\uFF5C" + e.message, "error");
    if ($("dialog").open) {
      let p = $("modal").querySelector(".modalerror");
      if (p) p.textContent = e.message;
    }
    return null;
  } finally {
    ui.busy = false;
  }
}

// ../../../../tmp/exchange-backup-CTaKFr/components/modal.js
function modal(html) {
  $("modal").innerHTML = html + '<p class="modalerror negative"></p>';
  $("dialog").showModal();
}

// ../../../../tmp/exchange-backup-CTaKFr/actions/admin.js
$("admin").onclick = () => modal(
  "<h2>\u7BA1\u7406\u54E1\u5F8C\u53F0</h2>" + field("\u7BA1\u7406\u91D1\u9470", '<input id="adminkey" type="password" autocomplete="off">') + field(
    "\u64CD\u4F5C",
    '<select id="adminaction"><option value="inject">\u9020\u5E02\u5546\u6CE8\u8CC7\uFF0F\u56DE\u6536</option><option value="pool">\u7D50\u7B97\u6C60\u6CE8\u8CC7\uFF0F\u56DE\u6536</option><option value="pause">\u5168\u5E02\u5834\u66AB\u505C\uFF0F\u6062\u5FA9</option><option value="halt">\u80A1\u7968\u505C\u724C\uFF0F\u6062\u5FA9</option><option value="shares">\u589E\u767C\uFF0F\u56DE\u6536\u9020\u5E02\u5EAB\u5B58</option><option value="resolve">\u4EBA\u5DE5\u78BA\u8A8D\u9078\u624B\u8EAB\u5206\uFF0F\u6539\u540D</option><option value="settings">\u8ABF\u6574\u5831\u50F9\u53C3\u6578</option><option value="quote">\u91CD\u5EFA\u639B\u55AE</option><option value="early-list">\u63D0\u524D\u4E0A\u5E02\uFF08\u9650\u7121\u8A8D\u8CFC\uFF09</option><option value="sync">\u7ACB\u5373\u540C\u6B65\u6392\u884C\u699C</option><option value="replica-pull">\u4EA4\u63A5\uFF1A\u64F7\u53D6\u5DF2\u51CD\u7D50\u5099\u63F4\u5E33\u672C</option><option value="settle">\u78BA\u8A8D\u6708\u5E95\u7D50\u7B97</option><option value="reset">\u91CD\u8A2D\u767B\u5165\u78BC</option><option value="audit">\u67E5\u770B\u7A3D\u6838\u7D00\u9304</option></select>'
  ) + field("\u91D1\u984D\uFF0F\u80A1\u6578\uFF08\u8CA0\u6578\u56DE\u6536\uFF09", '<input id="amount" type="number" value="1000000">') + field(
    "\u80A1\u7968",
    '<select id="ak">' + ui.S.stocks.map((x) => '<option value="' + x.id + '">' + esc(x.name) + "</option>").join("") + "</select>"
  ) + field("\u78BA\u8A8D\u5F8C\u7684\u9078\u624B\u540D\u7A31\uFF08\u50C5\u8EAB\u5206\u4FEE\u6B63\uFF09", '<input id="resolveName">') + field(
    "\u73A9\u5BB6",
    '<select id="au">' + ui.S.users.map((x) => '<option value="' + x.id + '">' + esc(x.name) + "</option>").join("") + "</select>"
  ) + '<label><input id="pausevalue" type="checkbox" checked> \u66AB\u505C\uFF08\u53D6\u6D88\u52FE\u9078\u5373\u6062\u5FA9\uFF09</label>' + field(
    "\u50F9\u5DEE %",
    '<input id="spread" type="number" min="1" max="30" step="0.1" value="' + (ui.S.settings.spread * 100).toFixed(1) + '">'
  ) + field("\u6BCF\u6A94\u57FA\u790E\u80A1\u6578", num("lot", ui.S.settings.lot)) + field("\u5EAB\u5B58\u654F\u611F\u5EA6 \xD7100", num("sensitivity", Math.round(ui.S.settings.sensitivity * 100))) + '<button class="danger" id="adminrun">\u57F7\u884C\u64CD\u4F5C</button><pre id="adminresult" style="white-space:pre-wrap;overflow-wrap:anywhere"></pre>'
);
async function adminAction(b, d) {
  if (b.id === "adminrun") {
    ui.adminKey = $("adminkey").value;
    let a = $("adminaction").value;
    try {
      if (a === "audit")
        $("adminresult").textContent = JSON.stringify(
          (await api("admin/audit", void 0, true)).audit,
          null,
          2
        );
      else if (a === "replica-pull") {
        if (confirm("\u78BA\u5B9A\u5099\u63F4\u7AEF\u5DF2\u505C\u6B62\u4EA4\u6613\uFF1F")) {
          let r = await api("admin/replica-pull", { confirm: "\u4F86\u6E90\u5DF2\u51CD\u7D50" }, true);
          $("adminresult").textContent = JSON.stringify(r, null, 2);
          await refresh(true, true);
        }
      } else if (confirm("\u78BA\u5B9A\u57F7\u884C\u7BA1\u7406\u64CD\u4F5C\uFF1F")) {
        let j = await action(
          a === "reset" ? "admin/reset" : a === "sync" ? "admin/sync" : "admin/action",
          {
            action: a,
            name: $("resolveName").value,
            amount: +$("amount").value,
            k: $("ak").value,
            u: $("au").value,
            value: $("pausevalue").checked,
            spread: +$("spread").value,
            lot: +$("lot").value,
            sensitivity: +$("sensitivity").value
          },
          true
        );
        if (j) $("adminresult").textContent = j.code ? "\u65B0\u767B\u5165\u78BC\uFF1A" + j.code : "\u64CD\u4F5C\u5B8C\u6210";
      }
    } catch (e) {
      $("adminresult").textContent = e.message;
    }
  }
}

// ../../../../tmp/exchange-backup-CTaKFr/actions/auth.js
async function authAction(b, d) {
  if (b.id === "register" || b.id === "login") {
    let j = await action(b.id, {
      name: $("loginname").value,
      ...b.id === "login" ? { code: $("logincode").value } : {}
    });
    if (j) {
      $("dialog").close();
      if (j.code)
        modal(
          '<h2>\u8ACB\u4FDD\u5B58\u4F60\u7684\u767B\u5165\u78BC</h2><p>\u9019\u4E0D\u662F\u79C1\u4EBA\u5BC6\u78BC\u3002\u53EA\u6703\u986F\u793A\u9019\u4E00\u6B21\u3002</p><input id="newcode" class="max" readonly value="' + esc(j.code) + '"><button id="copycode">\u8907\u88FD\u767B\u5165\u78BC</button>'
        );
    }
  }
  if (b.id === "copycode") {
    await navigator.clipboard.writeText($("newcode").value);
    notice("\u5DF2\u8907\u88FD");
  }
  if (b.id === "logout") {
    await action("logout", {});
    $("dialog").close();
  }
}

// ../../../../tmp/exchange-backup-CTaKFr/actions/trade.js
async function tradeAction(b, d) {
  if (b.id === "financeTrade" && confirm("\u4F7F\u7528\u878D\u8CC7\u8CB7\u5165\uFF1F\u65E5\u5229\u7387 0.5%\uFF0C\u672A\u6210\u4EA4\u9918\u91CF\u53D6\u6D88\u3002"))
    await action("finance-buy", {
      k: ui.selected,
      side: "buy",
      type: $("type").value,
      q: +$("q").value,
      price: +$("price").value
    });
  if (b.id === "trade" || b.id === "condition") {
    let side = $("side").value, order = {
      k: ui.selected,
      side: side === "intraday" ? "short" : side,
      ...side === "intraday" ? { intraday: true } : {},
      type: $("type").value,
      q: +$("q").value,
      price: +$("price").value
    };
    if (b.id === "condition")
      await action("condition", {
        ...order,
        trigger: $("trigger").value,
        target: +$("target").value
      });
    else await action(side === "short" || side === "intraday" ? "short" : side === "cover" ? "cover" : "order", order);
  }
}

// ../../../../tmp/exchange-backup-CTaKFr/actions/bank.js
async function bankAction(b, d) {
  if (b.id === "creditBorrow" && confirm("\u78BA\u8A8D\u501F\u6B3E\uFF1F\u6BCF\u65E5\u5229\u7387 1%\u3002"))
    await action("credit-borrow", { amount: +$("borrowAmount").value });
  if (d.repay) {
    let l = d.repay === "credit" ? me().creditLoan : me().financeLoans[d.loanstock];
    if (l)
      modal(
        "<h2>\u511F\u9084\u8CB8\u6B3E</h2>" + field(
          "\u91D1\u984D",
          num("repayAmount", Math.max(1, Math.min(me().available, l.principal + l.interest)))
        ) + '<button class="primary" data-send-repay="' + d.repay + '" data-loanstock="' + esc(d.loanstock || "") + '">\u78BA\u8A8D\u9084\u6B3E</button>'
      );
  }
  if (d.sendRepay && await action("bank-repay", {
    kind: d.sendRepay,
    k: d.loanstock,
    amount: +$("repayAmount").value
  }))
    $("dialog").close();
  if (b.id === "declareBankruptcy" && confirm("\u5BA3\u544A\u7834\u7522\u5C07\u6E05\u9664\u6301\u5009\u8207\u5269\u9918\u8CC7\u7522\u4E26\u8A18\u9304\u7834\u7522\u6B21\u6578\uFF0C\u78BA\u5B9A\uFF1F"))
    await action("declare-bankruptcy", {});
  if (b.id === "revive" && confirm("\u5FA9\u6D3B\u5C07\u7372\u5F97 100 \u842C\uFF0C\u4F46\u7AF6\u8CFD\u8CC7\u7522\u6263\u9664\u540C\u984D\uFF0C\u78BA\u5B9A\uFF1F"))
    await action("revive", {});
}

// ../../../../tmp/exchange-backup-CTaKFr/actions/navigation.js
function switchPage(p) {
  ui.page = p;
  ui.selected = null;
  ui.player = null;
  ui.search = "";
  render();
}

// ../../../../tmp/exchange-backup-CTaKFr/actions/events.js
$("nav").addEventListener("click", (e) => {
  let b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.region) {
    ui.marketRegion = b.dataset.region;
    ui.seasonChoice = "auto";
    ui.page = "market";
    ui.selected = null;
    ui.player = null;
    ui.search = "";
    refresh(true, true);
  } else if (b.dataset.page) {
    switchPage(b.dataset.page);
    if (ui.S?.publicSnapshotAt && ["portfolio", "bank", "orders", "achievements", "ipo"].includes(b.dataset.page))
      refresh(true, true);
  }
});
$("close").onclick = () => $("dialog").close();
$("account").onclick = () => {
  if (ui.S?.u) {
    modal("<h2>" + esc(ui.S.accounts[ui.S.u] || "\u5E33\u865F") + '</h2><button id="logout">\u767B\u51FA</button>');
    return;
  }
  modal(
    "<h2>\u5E33\u865F\u767B\u5165</h2>" + field("\u81EA\u8A02\u5E33\u865F", '<input id="loginname" autocomplete="username">') + field(
      "\u7CFB\u7D71\u767B\u5165\u78BC\uFF08\u4E0D\u662F\u4F60\u7684\u79C1\u4EBA\u5BC6\u78BC\uFF09",
      '<input id="logincode" autocomplete="off" type="password">'
    ) + '<div class="row"><button class="primary" id="login">\u767B\u5165</button><button id="register">\u5EFA\u7ACB\u65B0\u5E33\u865F</button></div><p class="muted">\u8A3B\u518A\u53EA\u9700\u5E33\u865F\uFF1B\u5C08\u7528\u767B\u5165\u78BC\u7531\u7CFB\u7D71\u7522\u751F\uFF0C\u8ACB\u59A5\u5584\u4FDD\u5B58\u3002</p>'
  );
};
document.addEventListener("input", (e) => {
  if (e.target.id === "maxrange") maxCalc();
  if (["side", "type", "price", "q"].includes(e.target.id)) preview();
  if (e.target.id === "achSearch") {
    ui.achievementSearch = e.target.value;
    let start = e.target.selectionStart;
    render();
    $("achSearch")?.focus();
    try {
      $("achSearch").setSelectionRange(start, start);
    } catch {
    }
  }
  if (e.target.id === "search") {
    ui.search = e.target.value;
    let start = e.target.selectionStart;
    render();
    $("search")?.focus();
    try {
      $("search").setSelectionRange(start, start);
    } catch {
    }
  }
});
var editingOrder = null;
function editOrderDialog(o, condition = false) {
  if (!o) {
    notice("\u59D4\u8A17\u5DF2\u8B8A\u52D5\uFF0C\u8ACB\u91CD\u65B0\u6574\u7406", "error");
    return;
  }
  editingOrder = { ...o, condition };
  let market2 = condition && o.type === "market";
  modal(
    "<h2>\u4FEE\u6539" + (condition ? "\u689D\u4EF6\u55AE" : "\u59D4\u8A17") + "</h2><p>" + esc(stock(o.k)?.name || o.k) + " \xB7 " + esc(orderLabel(o)) + "</p>" + field(condition ? "\u59D4\u8A17\u80A1\u6578" : "\u5269\u9918\u80A1\u6578\uFF08\u4E0D\u542B\u5DF2\u6210\u4EA4\uFF09", num("editQty", o.q)) + (market2 ? '<p class="muted">\u5E02\u50F9\u689D\u4EF6\u55AE\u53EA\u53EF\u4FEE\u6539\u80A1\u6578\u3002</p>' : field("\u9650\u50F9", num("editPrice", o.price))) + '<p class="muted">' + (condition ? "\u89F8\u767C\u689D\u4EF6\u4E0D\u8B8A\uFF1B\u89F8\u767C\u6642\u91CD\u65B0\u6AA2\u67E5\u8CC7\u91D1\u53CA\u5EAB\u5B58\u3002" : "\u540C\u50F9\u6E1B\u91CF\u4FDD\u7559\u6392\u968A\u9806\u4F4D\uFF1B\u6539\u50F9\u6216\u589E\u91CF\u91CD\u65B0\u6392\u968A\u3002\u82E5\u59D4\u8A17\u5DF2\u8B8A\u52D5\uFF0C\u4FEE\u6539\u6703\u88AB\u62D2\u7D55\u3002") + '</p><button class="primary max" id="confirmEditOrder">\u78BA\u8A8D\u6539\u55AE</button>'
  );
}
document.addEventListener("change", (e) => {
  if (e.target.id === "seasonSelect") {
    ui.seasonChoice = e.target.value;
    ui.selected = null;
    ui.player = null;
    ui.search = "";
    refresh(true, true);
    return;
  }
  if (e.target.id === "achFilter") {
    ui.achievementFilter = e.target.value;
    render();
  }
  if (e.target.id === "achCategory") {
    ui.achievementCategory = e.target.value;
    render();
  }
  if (["side", "type", "price", "q"].includes(e.target.id)) preview();
});
document.addEventListener("click", async (e) => {
  let b = e.target.closest("button");
  if (!b) return;
  let d = b.dataset;
  if (b.id === "postStockNews") {
    const input = $("stockNewsText"), value = input?.value.trim();
    if (!value) {
      notice("\u8ACB\u8F38\u5165\u6D88\u606F\u5167\u5BB9", "error");
      return;
    }
    b.disabled = true;
    try {
      if (await action("stock-news", { k: ui.selected, text: value }) && input)
        input.value = "";
    } finally {
      b.disabled = false;
    }
    return;
  }
  if (d.borrowstock) {
    await action("borrow-stock", { k: d.borrowstock });
    return;
  }
  if (d.lendstock) {
    const k = d.lendstock, a = ui.S.users.find((x) => x.id === ui.S.u);
    modal("<h2>\u8A2D\u5B9A\u80A1\u7968\u51FA\u501F</h2><p>" + esc(stock(k)?.name || k) + "\uFF1A0 \u80A1\u53D6\u6D88\u672A\u501F\u51FA\u7684\u984D\u5EA6\u3002</p>" + field("\u9858\u610F\u51FA\u501F\u80A1\u6578", '<input id="lendQty" type="number" min="0" step="1" value="' + (a?.lendOffer?.[k] || 0) + '">') + '<button data-send-lend="' + k + '">\u78BA\u8A8D\u8A2D\u5B9A</button>');
    return;
  }
  if (d.sendLend) {
    if (await action("lend-offer", { k: d.sendLend, q: +$("lendQty").value })) $("dialog").close();
    return;
  }
  if (b.id === "toggleInactiveAch") {
    ui.showInactiveAchievements = !ui.showInactiveAchievements;
    render();
  }
  if (d.historymonth) {
    if (ui.openHistoryMonths.has(d.historymonth)) ui.openHistoryMonths.delete(d.historymonth);
    else ui.openHistoryMonths.add(d.historymonth);
    render();
  }
  if ("title" in d) await action("title", { title: d.title });
  if ("marketipo" in d) switchPage("ipo");
  if ("marketback" in d) switchPage("market");
  if (d.stock) {
    ui.page = "market";
    ui.selected = d.stock;
    ui.marketRegion = regionOf(stock(ui.selected));
    render();
  }
  if ("back" in d) {
    ui.selected = null;
    render();
  }
  if (d.player) {
    ui.player = d.player;
    render();
  }
  if ("playerback" in d) {
    ui.player = null;
    render();
  }
  if (d.rank) {
    $("maxrange").value = d.rank;
    maxCalc();
  }
  if (d.propose) await action("propose", { name: d.propose, region: ui.marketRegion });
  if (d.bid) {
    let i = ui.S.ipos.find((a) => a.id === d.bid);
    modal(
      "<h2>" + esc(i.name) + ' IPO</h2><p class="countdown" data-end="' + i.end + '"></p><p id="ipoIndicative">\u76EE\u524D\u9810\u4F30\u4E0A\u5E02\u50F9 <strong class="gold">' + fmt(i.indicativePrice ?? i.floor) + "</strong> \xB7 \u5DF2\u8A8D\u8CFC " + fmt(i.demand) + " / 5,000 \u80A1</p>" + field(
        "\u6700\u9AD8\u9858\u4ED8\u50F9\u683C\uFF08\u5E95\u50F9 " + fmt(i.floor) + "\uFF09",
        num("bidprice", i.myBid?.price || i.floor)
      ) + field(
        "\u80A1\u6578\uFF08\u8A2D\u70BA 0 \u64A4\u56DE\uFF09",
        '<input id="bidq" type="number" min="0" max="5000" value="' + (i.myBid?.q || 10) + '">'
      ) + '<button class="primary" data-sendbid="' + i.id + '">\u63D0\u4EA4\u8A8D\u8CFC</button>'
    );
    updateClock();
  }
  if (d.sendbid) {
    if (await action("bid", { id: d.sendbid, price: +$("bidprice").value, q: +$("bidq").value }))
      $("dialog").close();
  }
  if (d.editOrder) editOrderDialog(ui.S.orders.find((o) => o.id === d.editOrder));
  if (d.editCondition)
    editOrderDialog(
      ui.S.conditions.find((o) => o.id === d.editCondition && o.status === "waiting"),
      true
    );
  if (b.id === "confirmEditOrder" && editingOrder) {
    let o = editingOrder;
    let payload = {
      id: o.id,
      k: o.k,
      side: o.kind || o.side,
      oldQ: o.q,
      oldPrice: o.price,
      q: +$("editQty").value,
      price: $("editPrice") ? +$("editPrice").value : 0
    };
    if (await action(o.condition ? "amend-condition" : "amend", payload)) {
      $("dialog").close();
      editingOrder = null;
    }
  }
  if (d.cancel) await action("cancel", { id: d.cancel });
  if (d.cc) await action("cancel-condition", { id: d.cc });
  if (d.margin)
    modal(
      "<h2>\u8FFD\u52A0\u4FDD\u8B49\u91D1</h2>" + field("\u91D1\u984D", num("marginamount", 1e4)) + '<button data-sendmargin="' + d.margin + '">\u8FFD\u52A0</button>'
    );
  if (d.sendmargin) {
    if (await action("margin", { k: d.sendmargin, amount: +$("marginamount").value }))
      $("dialog").close();
  }
  if ("bankpage" in d) switchPage("bank");
  if ("marketpage" in d) switchPage("market");
  if (["creditBorrow", "declareBankruptcy", "revive"].includes(b.id) || d.repay || d.sendRepay)
    return bankAction(b, d);
  if (["financeTrade", "trade", "condition"].includes(b.id)) return tradeAction(b, d);
  if (["register", "login", "logout", "copycode"].includes(b.id)) return authAction(b, d);
  if (b.id === "adminrun") return adminAction(b, d);
});

// ../../../../tmp/exchange-backup-CTaKFr/actions/rules.js
$("rules").onclick = () => modal(
  "<h2>\u4EA4\u6613\u6240\u898F\u5247</h2><p>\u6BCF\u6708\u7368\u7ACB\u8CFD\u5B63\u3002\u6BCF\u6708 1 \u65E5\u53F0\u7063\u6642\u9593\u4E9E\u670D 00:00\u3001\u6B50\u670D 07:00\u3001\u7F8E\u670D 16:00 \u5404\u81EA\u4F11\u5E02\u8207\u958B\u555F\u65B0\u8CFD\u5B63\uFF0C\u524D\u4E00\u5B63\u7684\u8CC7\u7522\u8207\u65B0\u5B63\u5B8C\u5168\u9694\u96E2\uFF1B\u7F8E\u670D\u4F11\u5E02\u5F8C\u7D71\u4E00\u7D50\u7B97\u3002\u521D\u59CB\u865B\u64EC\u8CC7\u91D1 100 \u842C\u3002\u524D 200 \u540D\u53EF\u767C\u8D77 IPO\uFF0C\u91CD\u65B0\u4E0A\u5E02\u524D 500 \u540D\uFF1B\u6B63\u5F0F\u9700\u5169\u500B\u5E33\u865F\uFF0C12 \u6708\u6E2C\u8A66\u53EA\u9700\u4E00\u500B\u3002\u6BCF\u6A94 10,000 \u80A1\uFF0CIPO \u6700\u591A\u8A8D\u8CFC 5,000 \u80A1\uFF1B\u4F4E\u5E95\u50F9\u8D77\u6A19\uFF0C\u8A8D\u8CFC\u71B1\u5EA6\u8207\u51FA\u50F9\u5171\u540C\u6C7A\u5B9A\u7D71\u4E00\u4E0A\u5E02\u50F9\uFF0C\u8A8D\u8CFC\u4E0D\u8DB3\u6703\u6298\u50F9\uFF0C\u51FA\u50F9\u4F4E\u65BC\u4E0A\u5E02\u50F9\u4E0D\u7372\u914D\u3002\u6708\u5E95\u4EE5\u5171\u540C\u7D50\u7B97\u6C60\u5206\u914D\uFF0C\u524D 50 \u540D\u4E09\u500D\u52A0\u6210\uFF0C\u6BCF\u80A1\u6700\u9AD8\u70BA\u6392\u540D\u5E95\u50F9\u516C\u5F0F\u7684 1.5 \u500D\u3002\u6700\u5F8C 24 \u5C0F\u6642\u9020\u5E02\u5831\u50F9\u9010\u6B65\u9760\u8FD1\u9810\u4F30\u7D50\u7B97\u50F9\uFF0C\u73A9\u5BB6\u4ECD\u53EF\u81EA\u7531\u639B\u55AE\u3002</p><p>\u9020\u5E02\u5546\u6709\u9650\u8CC7\u91D1\u8207\u5EAB\u5B58\uFF1B\u6B63\u5E38\u639B\u55AE\u7528\u76E1\u6642\u6703\u5617\u8A66\u88DC\u4E0A\u9060\u50F9\u5C0F\u984D\u639B\u55AE\uFF0C\u6210\u4EA4\u4E0D\u4FDD\u8B49\u3002\u5E02\u50F9\u55AE\u53EF\u90E8\u5206\u6210\u4EA4\uFF0C\u672A\u6210\u4EA4\u9918\u91CF\u53D6\u6D88\u3002\u4EA4\u6613\u8207\u9020\u5E02\u5546\u501F\u5238\u514D\u624B\u7E8C\u8CBB\uFF1B\u653E\u7A7A\u53EF\u52A0\u78BC\u6216\u9650\u50F9\uFF0C\u9020\u5E02\u5546\u501F\u5238\u4E0A\u9650\u70BA\u767C\u884C\u91CF 50%\uFF08\u5DF2\u6210\u4EA4\u820A\u7A7A\u55AE\u4E0D\u8FFD\u6EAF\uFF09\uFF0C\u5DF2\u639B\u672A\u6210\u4EA4\u878D\u5238\u6703\u5360\u7528\u984D\u5EA6\u3002\u4E00\u822C\u5238\u7528\u76E1\u5F8C\u53EF\u7121\u5238\u7576\u6C96\uFF0C\u4E0D\u9650\u5168\u5E02\u5834\u65E5\u5167\u80A1\u6578\uFF0C\u4F46\u4ECD\u9808\u81EA\u6709\u4FDD\u8B49\u91D1\u8207\u771F\u5BE6\u6210\u4EA4\u3002\u53F0\u7063\u5348\u591C\uFF08\u6216\u5B63\u672B\u5340\u57DF\u4F11\u5E02\uFF09\u524D\u9808\u56DE\u88DC\u6216\u5411\u81EA\u9858\u51FA\u501F\u73A9\u5BB6\u501F\u5230\u80A1\u7968\uFF0C\u7D04\u6BCF\u65E5 0.5% \u501F\u5238\u8CBB\u3002\u672A\u501F\u5230\u4E14\u672A\u56DE\u88DC\u7684\u9918\u984D\u5373\u8A18\u9055\u7D04\u4EA4\u5272\uFF0C\u96A8\u5F8C\u5F37\u5236\u56DE\u88DC\uFF0C\u672A\u80FD\u5B8C\u6210\u5247\u7834\u7522\uFF1B\u9055\u7D04\u7D00\u9304\u4E0D\u56E0\u56DE\u88DC\u6216\u5FA9\u6D3B\u6D88\u9664\u3002100% \u81EA\u6709\u4FDD\u8B49\u91D1\uFF0C\u98A8\u96AA\u53C3\u8003\u50F9\u5E73\u6642\u7531\u8FD1\u671F\u6210\u4EA4\u8A0A\u865F 85% \u8207\u9020\u5E02\u4F30\u503C 15% \u7D44\u6210\uFF1B\u6BCF\u5BE6\u969B\u6210\u4EA4 200 \u80A1\u66F4\u65B0\u4E00\u534A\u6210\u4EA4\u8A0A\u865F\uFF0C\u55AE\u7B46\u5C0F\u984D\u6210\u4EA4\u5F71\u97FF\u5F88\u5C0F\u3002\u958B\u653E\u666E\u901A\u73FE\u80A1\u81EA\u6210\u4EA4\uFF08\u9808\u6709\u8DB3\u984D\u73FE\u91D1\u8207\u80A1\u7968\uFF09\uFF0C\u516C\u958B\u6A19\u793A\u4E14\u50C5\u6309 25% \u80A1\u6578\u66F4\u65B0\u98A8\u96AA\u53C3\u8003\u50F9\uFF1B\u4E0D\u7522\u751F\u5DF2\u5BE6\u73FE\u640D\u76CA\uFF0C\u878D\u8CC7\u3001\u878D\u5238\u53CA\u56DE\u88DC\u4E0D\u53EF\u81EA\u6210\u4EA4\u3002\u5B63\u672B\u6700\u5F8C 24 \u5C0F\u6642\u9010\u6F38\u56DE\u6B78\u7D50\u7B97\u53C3\u8003\uFF1B\u6BCF\u65E5\u4F9D\u6628\u6536\uFF08\u4E0A\u5E02\u9996\u65E5\u4F9D\u767C\u884C\u50F9\uFF09\u9650\u5236\u6F32\u8DCC \xB110%\uFF0C\u8D85\u51FA\u50F9\u683C\u7684\u639B\u55AE\u4FDD\u7559\u4F46\u66AB\u505C\u64AE\u5408\uFF0C\u6240\u6709\u6210\u4EA4\u53CA\u98A8\u96AA\u53C3\u8003\u50F9\u53D7\u9650\uFF1B\u5404\u5340\u7D50\u7B97\u524D\u6700\u5F8C24\u5C0F\u6642\u89E3\u9664\u3002\u8667\u640D75%\u555F\u52D510\u5206\u9418\u8FFD\u7E73\u5012\u6578\uFF0C\u53EF\u8FFD\u52A0\u4FDD\u8B49\u91D1\u6216\u56DE\u88DC\uFF0C\u903E\u671F\u5F37\u5236\u56DE\u88DC\u50C5\u64AE\u5408\u73A9\u5BB6\u73FE\u80A1\u8CE3\u55AE\uFF0C\u9055\u7D04\u7834\u7522\u6B78\u96F6\u3002\u699C\u5916\u9023\u7E8C60\u5206\u9418\u4E0B\u5E02\u3002\u6240\u6709\u73FE\u91D1\u3001\u6301\u80A1\u8207\u6210\u4EA4\u516C\u958B\uFF0C\u672A\u6210\u4EA4\u639B\u55AE\u533F\u540D\u3002</p>"
);

// ../../../../tmp/exchange-backup-CTaKFr/backup-control.js
$("replicaControl").onclick = () => modal("<h2>\u4E3B\u5099\u7AD9\u5207\u63DB</h2><p>\u53EA\u6709\u53E6\u4E00\u7AD9\u505C\u6B62\u4EA4\u6613\u5F8C\uFF0C\u624D\u80FD\u555F\u7528\u672C\u5099\u63F4\u7AD9\u3002\u81EA\u52D5\u540C\u6B65\u6BCF\u4E94\u5206\u9418\u4E00\u6B21\uFF0C\u7DCA\u6025\u5207\u63DB\u53EF\u80FD\u907A\u5931\u6700\u5F8C\u4E00\u6B21\u6210\u529F\u540C\u6B65\u5F8C\u7684\u4EA4\u6613\u3002</p>" + field("\u5099\u63F4\u7BA1\u7406\u91D1\u9470", '<input id="replicaKey" type="password" autocomplete="off">') + '<div class="row"><button id="replicaPull">\u64F7\u53D6\u5DF2\u51CD\u7D50\u4F86\u6E90</button><button class="primary" id="replicaOn">\u555F\u7528\u5099\u63F4\u4EA4\u6613</button><button class="danger" id="replicaOff">\u51CD\u7D50\u5099\u63F4\u4EA4\u6613</button></div><p><label><input id="replicaEmergency" type="checkbox"> \u539F\u7AD9\u5B8C\u5168\u5931\u806F\uFF1A\u6211\u5DF2\u5728\u5916\u90E8\u505C\u7528\u539F\u7AD9\uFF0C\u4E26\u63A5\u53D7\u6700\u5F8C\u4E00\u6B21\u540C\u6B65\u5F8C\u53EF\u80FD\u907A\u5931\u8CC7\u6599</label></p><pre id="replicaResult" style="white-space:pre-wrap"></pre>');
document.addEventListener("click", async (e) => {
  const id = e.target.closest("button")?.id;
  if (!["replicaPull", "replicaOn", "replicaOff"].includes(id)) return;
  if (!BACKUP_API) {
    $("replicaResult").textContent = "\u5F8C\u7AEF\u5C1A\u672A\u8A2D\u5B9A";
    return;
  }
  if (id === "replicaOn" && !confirm("\u78BA\u5B9A\u539F\u7AD9\u5DF2\u505C\u6B62\u4EA4\u6613\uFF1F")) return;
  if (id === "replicaOff" && !confirm("\u78BA\u8A8D\u51CD\u7D50\u4EA4\u6613\u53CA\u5B9A\u6642\u64AE\u5408\uFF1F")) return;
  if (id === "replicaPull" && !confirm("\u78BA\u8A8D\u4F86\u6E90\u5DF2\u51CD\u7D50\uFF0C\u4E14\u672C\u6B21\u64F7\u53D6\u662F\u70BA\u4E86\u4EA4\u63A5\u5E33\u672C\uFF1F")) return;
  const key = $("replicaKey").value, path = id === "replicaPull" ? "pull" : "enable", body = id === "replicaPull" ? { confirm: "\u4F86\u6E90\u5DF2\u51CD\u7D50" } : { enabled: id === "replicaOn", confirm: "\u539F\u7AD9\u5DF2\u505C\u6B62\u4EA4\u6613", ...$("replicaEmergency").checked ? { emergencyConfirm: "\u6211\u5DF2\u5728\u5916\u90E8\u505C\u7528\u539F\u7AD9\u4E14\u63A5\u53D7\u6700\u5F8C\u5099\u4EFD\u5F8C\u8CC7\u6599\u53EF\u80FD\u907A\u5931" } : {} };
  try {
    const r = await fetch(BACKUP_API + "/control/" + path, { method: "POST", headers: { "content-type": "application/json", "x-admin-key": key }, body: JSON.stringify(body) });
    const data = await r.json();
    $("replicaResult").textContent = r.ok && data.ok ? "\u64CD\u4F5C\u5B8C\u6210\u3002" + (data.lastSync ? "\u6700\u5F8C\u540C\u6B65 " + stamp(data.lastSync) : "") : data.error || "\u64CD\u4F5C\u5931\u6557";
    if (r.ok && data.ok) await refresh(true, true);
  } catch (e2) {
    $("replicaResult").textContent = e2.message;
  }
});

// ../../../../tmp/exchange-backup-CTaKFr/app.js
refresh(true);
setInterval(() => refresh(), 5e3);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) refresh();
});
setInterval(updateClock, 1e3);
