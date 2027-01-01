// Legacy import fixtures and offline compatibility only. Never used on new writes.
const SECTION_KEYS = [
  'accounts',
  'users',
  'stocks',
  'orders',
  'ipos',
  'conditions',
  'candidates',
  'regional',
  'trades',
  'audit',
  'history',
  'trailing',
];
const CHUNK_SIZE = 100000,
  SECTION_STRIDE = 1000000;
export function encodeChunks(state) {
  const header = { ...state },
    chunks = new Map();
  for (const k of SECTION_KEYS) delete header[k];
  const add = (section, value) => {
    for (let i = 0, n = 0; i < value.length; n++) {
      let end = Math.min(i + CHUNK_SIZE, value.length);
      // Don't split a Unicode surrogate pair across SQLite text values.
      if (
        end < value.length &&
        value.charCodeAt(end - 1) >= 0xd800 &&
        value.charCodeAt(end - 1) <= 0xdbff
      )
        end--;
      chunks.set(section * SECTION_STRIDE + n, value.slice(i, end));
      i = end;
    }
  };
  const prefix = JSON.stringify(header).slice(0, -1);
  add(0, prefix);
  let comma = prefix === '{' ? '' : ',';
  SECTION_KEYS.forEach((k, i) => {
    if (state[k] !== undefined) {
      add(i + 1, comma + JSON.stringify(k) + ':' + JSON.stringify(state[k]));
      comma = ',';
    }
  });
  add(SECTION_KEYS.length + 1, '}');
  return chunks;
}
