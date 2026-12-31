import { table, empty } from '../core/selectors.js';
import { esc, fmt } from '../core/format.js';
import { ui } from '../core/state.js';

function achievementPage(a) {
  let rows = ui.S.achievements || [],
    unlocked = rows.filter((r) => r.unlocked),
    current = rows.find((r) => r.id === ui.S.activeTitle);
  let filtered = rows.filter(
    (r) =>
      (ui.achievementFilter === 'all' || (ui.achievementFilter === 'unlocked') === r.unlocked) &&
      (ui.achievementCategory === 'all' || r.category === ui.achievementCategory) &&
      (!ui.achievementSearch ||
        (r.title + ' ' + r.condition).toLowerCase().includes(ui.achievementSearch.toLowerCase())),
  );
  let groups = [
      ['wealth', '財富稱號'],
      ['bankrupt', '破產稱號'],
    ],
    kinds = [
      ['fan', '粉絲'],
      ['anti', '黑粉'],
      ['shareholder', '大股東'],
    ];
  let opts = (items, selected) =>
    items
      .map(
        ([id, label]) =>
          '<option value="' +
          id +
          '" ' +
          (selected === id ? 'selected' : '') +
          '>' +
          label +
          '</option>',
      )
      .join('');
  const equip = (r) =>
    r.unlocked && a
      ? '<button class="achievement-equip" data-title="' +
        esc(r.id) +
        '" ' +
        (ui.S.activeTitle === r.id ? 'disabled' : '') +
        '>' +
        (ui.S.activeTitle === r.id ? '佩戴中' : '佩戴') +
        '</button>'
      : '';
  const progress = (r) =>
    '<progress max="100" value="' +
    Math.max(0, Math.min(100, (r.progress / r.target) * 100)) +
    '" aria-label="解鎖進度"></progress><small>' +
    fmt(Math.min(r.progress, r.target)) +
    (r.category === 'shareholder' ? '%' : '') +
    ' / ' +
    fmt(r.target) +
    (r.category === 'shareholder' ? '%' : '') +
    '</small>';
  let staticCards = groups
    .map(([k, label]) => {
      let list = filtered.filter((r) => r.category === k);
      return list.length
        ? '<div class="panel"><h2>' +
            label +
            '</h2><div class="achievement-grid">' +
            list
              .map(
                (r) =>
                  '<article class="achievement-card ' +
                  (r.unlocked ? 'unlocked' : 'locked') +
                  '"><div class="row between"><strong>' +
                  esc(r.title) +
                  '</strong><span class="tag">' +
                  (r.unlocked ? '已解鎖' : '未解鎖') +
                  '</span></div><p>' +
                  esc(r.condition) +
                  '</p>' +
                  progress(r) +
                  equip(r) +
                  '</article>',
              )
              .join('') +
            '</div></div>'
        : '';
    })
    .join('');
  let stockRows = filtered.filter((r) => kinds.some(([k]) => k === r.category)),
    names = new Map();
  for (let r of stockRows) {
    if (!names.has(r.name)) names.set(r.name, {});
    names.get(r.name)[r.category] = r;
  }
  let ongoing = [],
    inactive = [];
  for (let [n, rs] of names)
    (Object.values(rs).some((r) => r.unlocked || r.progress > 0) ? ongoing : inactive).push([
      n,
      rs,
    ]);
  ongoing.sort(
    (a, b) =>
      Number(Object.values(b[1]).some((r) => r.unlocked)) -
        Number(Object.values(a[1]).some((r) => r.unlocked)) || a[0].localeCompare(b[0]),
  );
  let cols = kinds.filter(
    ([k]) => ui.achievementCategory === 'all' || ui.achievementCategory === k,
  );
  function rowsTable(list) {
    return (
      '<div class="achievement-table">' +
      table(
        ['選手', ...cols.map(([, label]) => label)],
        list.map(([n, rs]) => [
          esc(n),
          ...cols.map(([k]) => {
            let r = rs[k];
            return !r
              ? '—'
              : r.unlocked
                ? '<div class="achievement-cell"><span class="gold">✓ 已解鎖</span>' +
                  equip(r) +
                  '</div>'
                : r.progress > 0
                  ? '<div class="achievement-cell">' + progress(r) + '</div>'
                  : '<span class="muted">未開始</span>';
          }),
        ]),
      ) +
      '</div>'
    );
  }
  let shownInactive = ui.showInactiveAchievements || !!ui.achievementSearch;
  let stockSection =
    ui.achievementCategory === 'all' || cols.length
      ? '<div class="panel"><h2>選手成就</h2><div class="achievement-rules"><div><strong>粉絲</strong><span>單季做多已實現淨獲利達 10 萬</span></div><div><strong>黑粉</strong><span>單季放空已實現淨獲利達 10 萬</span></div><div><strong>大股東</strong><span>實際持有發行股數 20%（1 萬股時為 2,000 股）</span></div></div><p class="muted">只展開已開始或已解鎖的選手；進度為歷史最高紀錄。月底結算計入損益，不含浮盈、銀行利息及破產沒收。</p>' +
        (ongoing.length ? rowsTable(ongoing) : empty('目前沒有進行中或已解鎖的選手成就')) +
        (inactive.length
          ? '<div class="row between" style="margin-top:14px"><small>尚未開始：' +
            inactive.length +
            ' 位選手</small>' +
            (!ui.achievementSearch
              ? '<button id="toggleInactiveAch">' +
                (shownInactive ? '收起未開始' : '顯示未開始') +
                '</button>'
              : '') +
            '</div>' +
            (shownInactive ? rowsTable(inactive) : '')
          : '') +
        '</div>'
      : '';
  return (
    '<div class="panel"><div class="row between"><div><h2>我的成就</h2><p>已解鎖 <strong class="gold">' +
    unlocked.length +
    '</strong> / ' +
    rows.length +
    '</p></div><div><small>目前佩戴</small><p>' +
    (current ? '<span class="achievement-title">' + esc(current.title) + '</span>' : '未佩戴稱號') +
    '</p>' +
    (current ? '<button data-title="">卸下稱號</button>' : '') +
    '</div></div><p class="muted">正式賽季稱號永久保留，可自由更換，不影響交易。測試賽季成就不帶入正式賽季。</p>' +
    (!a ? '<p class="gold">登入後可查看自己的進度與佩戴稱號。</p>' : '') +
    '<div class="row"><select id="achFilter" aria-label="解鎖狀態">' +
    opts(
      [
        ['all', '全部成就'],
        ['unlocked', '已解鎖'],
        ['locked', '未解鎖'],
      ],
      ui.achievementFilter,
    ) +
    '</select><select id="achCategory" aria-label="成就類別">' +
    opts([['all', '全部類別'], ...groups, ...kinds], ui.achievementCategory) +
    '</select><input id="achSearch" type="search" placeholder="搜尋稱號或選手" value="' +
    esc(ui.achievementSearch) +
    '"></div></div>' +
    staticCards +
    stockSection +
    (!filtered.length && !stockSection ? empty('沒有符合條件的成就') : '')
  );
}
export { achievementPage };
