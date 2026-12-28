// Build road-following route geometry between verified station coordinates.
// Per leg we ask OSRM car routing (routing.openstreetmap.de) and OSRM
// foot-profile routing, and keep the car geometry unless it detours more
// than 35% longer than the foot geometry (one-way systems make car routing
// loop kilometres around; the BRTS median busway does not). The result is a
// road-following approximation of the corridor, not the exact busway.
// Output: data/geometry.json, cached so the site makes no routing calls.
// Re-run after station coordinate changes: node scripts/build-geometry.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = JSON.parse(fs.readFileSync(path.join(root, 'data/network.json'), 'utf8'));
const byId = Object.fromEntries(data.stations.map(s => [s.id, s]));
const sleep = ms => new Promise(r => setTimeout(r, ms));

function simplify(pts, tolDeg) {
  if (pts.length < 3) return pts;
  const keep = new Array(pts.length).fill(false);
  keep[0] = keep[pts.length - 1] = true;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let maxD = 0, idx = -1;
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1e-12;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / len;
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > tolDeg && idx > 0) { keep[idx] = true; stack.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

async function legRoute(profile, a, b) {
  const url = `https://routing.openstreetmap.de/routed-${profile}/route/v1/driving/` +
    `${a.lon},${a.lat};${b.lon},${b.lat}?overview=full&geometries=geojson&steps=false`;
  const res = await fetch(url, { headers: { 'User-Agent': 'surat-brts-live geometry build (karanrajbhar.in)' } });
  const j = await res.json();
  if (j.code !== 'Ok' || !j.routes?.[0]) return null;
  return { distanceKm: j.routes[0].distance / 1000,
    pts: j.routes[0].geometry.coordinates.map(([lon, lat]) => [lat, lon]) };
}

const out = { generated: new Date().toISOString().slice(0, 10),
  source: 'OSRM routing (routing.openstreetmap.de) over OpenStreetMap roads between verified station coordinates; per leg, car geometry unless it detours >35% vs foot profile (one-way loops), then foot geometry. Road-following approximation, not the exact BRTS median busway.',
  routes: {} };

for (const r of data.routes.filter(r => r.type === 'brts')) {
  const stops = r.stops.map(id => byId[id]).filter(s => s && s.lat != null);
  if (stops.length < 2) continue;
  const coords = [], legs = [];
  let totalKm = 0;
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i], b = stops[i + 1];
    const car = await legRoute('car', a, b); await sleep(350);
    const foot = await legRoute('foot', a, b); await sleep(350);
    let pick = car && foot ? (car.distanceKm > foot.distanceKm * 1.35 ? foot : car) : (car || foot);
    if (!pick) { // straight-line fallback, still labelled approximation
      pick = { distanceKm: 0, pts: [[a.lat, a.lon], [b.lat, b.lon]] };
      console.log(r.id, a.id, '->', b.id, 'NO ROUTE, straight fallback');
    }
    const legPts = simplify(pick.pts, 0.00012);
    const start = coords.length ? coords.length - 1 : 0;
    for (const p of (coords.length ? legPts.slice(1) : legPts))
      coords.push([+p[0].toFixed(5), +p[1].toFixed(5)]);
    legs.push({ from: a.id, to: b.id, start, end: coords.length - 1,
      distanceKm: +pick.distanceKm.toFixed(3) });
    totalKm += pick.distanceKm;
  }
  out.routes[r.id] = { distanceKm: +totalKm.toFixed(2), coords, legs };
  console.log(r.id, 'ok', out.routes[r.id].distanceKm, 'km,', coords.length, 'pts');
}
fs.writeFileSync(path.join(root, 'data/geometry.json'), JSON.stringify(out));
console.log('written', Math.round(fs.statSync(path.join(root, 'data/geometry.json')).size / 1024), 'KB');
