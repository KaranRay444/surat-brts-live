import { test } from 'node:test';
import assert from 'node:assert/strict';
import { olaUpstreamUrl, rewriteOlaJson } from '../src/ola-proxy.js';

test('proxy builds upstream URL with server-side key', () => {
  const u = olaUpstreamUrl(
    '/api/ola/tiles/vector/v1/styles/default-dark-standard/style.json',
    new URLSearchParams(), 'TESTKEY');
  assert.equal(u.origin, 'https://api.olamaps.io');
  assert.equal(u.pathname, '/tiles/vector/v1/styles/default-dark-standard/style.json');
  assert.equal(u.searchParams.get('api_key'), 'TESTKEY');
});

test('proxy rejects non-tile paths and traversal', () => {
  assert.equal(olaUpstreamUrl('/api/ola/places/v1/autocomplete', new URLSearchParams(), 'K'), null);
  assert.equal(olaUpstreamUrl('/api/ola/tiles/vector/v1/../secret', new URLSearchParams(), 'K'), null);
  assert.equal(olaUpstreamUrl('/other', new URLSearchParams(), 'K'), null);
});

test('client-supplied api_key is overridden by server key', () => {
  const u = olaUpstreamUrl('/api/ola/tiles/vector/v1/data/planet.json',
    new URLSearchParams('api_key=evil'), 'SERVERKEY');
  assert.equal(u.searchParams.get('api_key'), 'SERVERKEY');
});

test('style JSON URLs rewritten to same-origin proxy', () => {
  const out = rewriteOlaJson(
    '{"glyphs":"https://api.olamaps.io/tiles/vector/v1/fonts/{fontstack}/{range}.pbf"}',
    'https://surat-brts-live.vercel.app');
  assert.ok(out.includes('https://surat-brts-live.vercel.app/api/ola/tiles/vector/v1/fonts/'));
  assert.ok(!out.includes('api.olamaps.io'));
});
