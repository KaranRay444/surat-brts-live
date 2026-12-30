// Server-side Ola Maps proxy helpers.
// The API key lives only in the OLA_MAPS_API_KEY env var and is appended
// here, on the server. The browser only ever talks to /api/ola/* on this
// origin, so the key never appears in page source, URLs or tile requests
// visible to visitors.

const OLA_ORIGIN = 'https://api.olamaps.io';
// Only vector-tile assets are proxied: style, tilejson, tiles, glyphs, sprite.
const ALLOWED_PREFIX = '/tiles/vector/v1/';

export function olaUpstreamUrl(pathname, searchParams, apiKey) {
  if (!pathname.startsWith('/api/ola/')) return null;
  const rest = pathname.slice('/api/ola'.length);
  if (!rest.startsWith(ALLOWED_PREFIX)) return null;
  if (rest.includes('..')) return null;
  const url = new URL(OLA_ORIGIN + rest);
  for (const [k, v] of searchParams) {
    if (k !== 'api_key') url.searchParams.set(k, v);
  }
  url.searchParams.set('api_key', apiKey);
  return url;
}

// Style/tilejson documents point back at api.olamaps.io; rewrite those URLs
// to this origin's proxy so MapLibre keeps fetching through us (key hidden).
export function rewriteOlaJson(text, origin) {
  return text.split(OLA_ORIGIN).join(origin + '/api/ola');
}

export function isJsonPath(pathname) {
  return pathname.endsWith('.json');
}
