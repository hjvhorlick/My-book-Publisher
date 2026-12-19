const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (isObject(value)) {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value === undefined ? null : value);
}

function hash32(value, seed = 0x811c9dc5) {
  let hash = seed >>> 0;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/** Deterministic, browser-safe IDs; no random or time-based migration IDs. */
export function stableId(prefix, ...parts) {
  const source = stableStringify(parts);
  const first = hash32(source).toString(36);
  const second = hash32(source, 0x9e3779b9).toString(36);
  return `${prefix}-${first}${second}`;
}

export function fingerprint(value) {
  return stableId('fp', value).slice(3);
}
