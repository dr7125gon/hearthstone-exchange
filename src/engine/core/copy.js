// Engine records contain only plain data. A transaction can supply proxy
// objects, which the native structured clone algorithm cannot copy.
export function copyRecord(value) {
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(copyRecord);
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, copyRecord(item)]));
}
