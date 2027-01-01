export async function getSnapshot(url) {
  let r = await fetch(url + '?stock=' + Date.now(), {
    headers: { 'cache-control': 'no-cache' },
    signal: AbortSignal.timeout(20000),
  });
  if (!r.ok) throw Error('快照 HTTP ' + r.status);
  return await r.json();
}

export async function getRegionalSnapshots(env) {
  const feeds = [
    ['AP', env.SNAPSHOT_URL],
    [
      'NA',
      env.SNAPSHOT_NA_URL ||
        'https://github.com/dr7125gon/hearthstone-ladder/releases/download/exchange-snapshot-us/latest.json',
    ],
    [
      'EU',
      env.SNAPSHOT_EU_URL ||
        'https://github.com/dr7125gon/hearthstone-ladder/releases/download/exchange-snapshot-eu/latest.json',
    ],
  ];
  return Promise.all(
    feeds.map(async ([region, url]) => {
      try {
        return { region, snapshot: await getSnapshot(url) };
      } catch (e) {
        return { region, error: e.message };
      }
    }),
  );
}
