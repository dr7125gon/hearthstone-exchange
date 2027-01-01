export const json = (data, status = 200) =>
  Response.json(data, { status, headers: { 'cache-control': 'no-store' } });
export const unavailable = () => json({ error: '交易所服務異常，請稍後再試' }, 503);
export const obj = (env) => {
  if (!env.EXCHANGE) throw Error('EXCHANGE 資料庫綁定不存在');
  return env.EXCHANGE.get(env.EXCHANGE.idFromName('ap-standard-exchange-v1'));
};

export function call(env, endpoint, body) {
  return obj(env).fetch(
    'https://internal.invalid/internal/' + endpoint,
    body === undefined
      ? undefined
      : {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        },
  );
}
