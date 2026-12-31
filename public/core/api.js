import { ui } from './state.js';

async function api(route, data, admin = false) {
  let r = await fetch('/api/' + route, {
    method: data === undefined ? 'GET' : 'POST',
    headers: {
      ...(data !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(admin ? { 'x-admin-key': ui.adminKey } : {}),
    },
    ...(data !== undefined ? { body: JSON.stringify({ ...data, season: ui.S?.month }) } : {}),
  });
  let j;
  try {
    j = await r.json();
  } catch {
    throw Error(
      '交易所伺服器回傳非 JSON 資料（HTTP ' + r.status + '），請稍後重試或請管理員檢查 Worker 日誌',
    );
  }
  if (!r.ok) throw Error(j.error || 'HTTP ' + r.status);
  return j;
}
export { api };
