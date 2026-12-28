// Estimated-position engine. Deterministic: same timestamp -> same positions.
// Model: buses depart each terminal every headway minutes during service
// hours, travel the route geometry at AVG_SPEED_KMH, dwell DWELL_SEC at
// intermediate key stations. Positions are estimates, never live GPS.
//
// Geometry: data/geometry.json holds road-following polylines per route
// (OSRM over OpenStreetMap, see scripts/build-geometry.mjs). When geometry
// is supplied, buses move along real roads; otherwise they move along
// straight lines between stations (fallback, used in tests).
export const AVG_SPEED_KMH = 20;      // typical BRTS commercial speed assumption
export const DWELL_SEC = 25;
export const SERVICE_START_MIN = 360; // 06:00 IST (approximate, varies by route)
export const SERVICE_END_MIN = 1320;  // 22:00 IST (approximate)
export function headwayMin(minutesOfDay) {
  const peak = (minutesOfDay >= 420 && minutesOfDay < 660) || (minutesOfDay >= 1020 && minutesOfDay < 1260);
  return peak ? 10 : 20; // conservative end of reported 5-10 peak / 10-20 off-peak
}
export function haversineKm(a, b) {
  const R = 6371, dLa = (b.lat - a.lat) * Math.PI / 180, dLo = (b.lon - a.lon) * Math.PI / 180;
  const s = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}
export function bearingDeg(a, b) {
  const la1 = a.lat * Math.PI / 180, la2 = b.lat * Math.PI / 180, dLo = (b.lon - a.lon) * Math.PI / 180;
  const y = Math.sin(dLo) * Math.cos(la2);
  const x = Math.cos(la1) * Math.sin(la2) - Math.sin(la1) * Math.cos(la2) * Math.cos(dLo);
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}

// Build timed segments for an ordered list of stations that have coordinates.
// geometry (optional): {coords:[[lat,lon],...], legs:[{from,to,start,end,distanceKm}]}
// Legs must match consecutive pinned stations; if they don't, fall back to
// straight segments so a stale geometry file can never break positions.
export function buildPath(stations, geometry) {
  const pts = stations.filter(s => s.lat != null);
  const segs = []; let dist = 0, time = 0;
  const useGeo = geometry && Array.isArray(geometry.legs) &&
    geometry.legs.length === pts.length - 1 &&
    geometry.legs.every((l, i) => l.from === pts[i].id && l.to === pts[i + 1].id);
  for (let i = 0; i < pts.length - 1; i++) {
    let legPts, d;
    if (useGeo) {
      const leg = geometry.legs[i];
      legPts = geometry.coords.slice(leg.start, leg.end + 1).map(([lat, lon]) => ({ lat, lon }));
      if (legPts.length < 2) legPts = [pts[i], pts[i + 1]];
      d = leg.distanceKm > 0 ? leg.distanceKm : haversineKm(pts[i], pts[i + 1]);
    } else {
      legPts = [pts[i], pts[i + 1]];
      d = haversineKm(pts[i], pts[i + 1]);
    }
    const cum = [0];
    for (let k = 1; k < legPts.length; k++) cum.push(cum[k - 1] + haversineKm(legPts[k - 1], legPts[k]));
    const rawTotal = cum[cum.length - 1] || 1;
    const travelSec = d / AVG_SPEED_KMH * 3600;
    segs.push({ from: pts[i], to: pts[i + 1], pts: legPts, cum, rawTotal,
      distKm: d, startDistKm: dist, startSec: time, endSec: time + travelSec });
    dist += d; time += travelSec + (i < pts.length - 2 ? DWELL_SEC : 0);
  }
  return { pts, segs, totalKm: dist, totalSec: time, roadGeometry: !!useGeo };
}

function pointAlongSeg(seg, frac) {
  const target = Math.min(1, Math.max(0, frac)) * seg.rawTotal;
  let k = 1;
  while (k < seg.cum.length - 1 && seg.cum[k] < target) k++;
  const a = seg.pts[k - 1], b = seg.pts[k];
  const span = seg.cum[k] - seg.cum[k - 1] || 1e-9;
  const f = (target - seg.cum[k - 1]) / span;
  return { lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f,
    heading: bearingDeg(a, b) };
}

export function positionAt(path, elapsedSec) {
  if (elapsedSec < 0 || elapsedSec > path.totalSec || !path.segs.length) return null;
  for (let i = 0; i < path.segs.length; i++) {
    const seg = path.segs[i];
    if (elapsedSec <= seg.endSec) {
      const frac = seg.endSec === seg.startSec ? 0 : (elapsedSec - seg.startSec) / (seg.endSec - seg.startSec);
      const p = pointAlongSeg(seg, frac);
      return { ...p, fromStation: seg.from, toStation: seg.to, segIndex: i,
        etaNextSec: Math.max(0, seg.endSec - elapsedSec), dwelling: false,
        progressKm: seg.startDistKm + frac * seg.distKm };
    }
    if (elapsedSec < seg.endSec + DWELL_SEC && i < path.segs.length - 1) {
      const next = path.segs[i + 1];
      return { lat: seg.to.lat, lon: seg.to.lon, heading: bearingDeg(seg.to, next.to),
        fromStation: seg.to, toStation: seg.to, segIndex: i,
        etaNextSec: 0, dwelling: true, progressKm: seg.startDistKm + seg.distKm };
    }
  }
  const last = path.pts[path.pts.length - 1];
  const lastSeg = path.segs[path.segs.length - 1];
  return { lat: last.lat, lon: last.lon, heading: bearingDeg(lastSeg.from, last),
    fromStation: last, toStation: last, segIndex: path.segs.length - 1,
    etaNextSec: 0, dwelling: true, progressKm: path.totalKm };
}

// Reverse a geometry object for the opposite direction of travel.
export function reverseGeometry(geometry) {
  if (!geometry) return null;
  const coords = [...geometry.coords].reverse();
  const n = geometry.coords.length;
  const legs = [...geometry.legs].reverse().map(l => ({
    from: l.to, to: l.from, start: n - 1 - l.end, end: n - 1 - l.start,
    distanceKm: l.distanceKm }));
  return { coords, legs, distanceKm: geometry.distanceKm };
}

// All estimated buses on a route at a given IST minutes-of-day (float).
// geometryByRoute: optional map routeId -> geometry (forward direction).
export function busesOnRoute(route, stationById, minutesOfDay, geometryByRoute) {
  const stops = route.stops.map(id => stationById[id]).filter(Boolean);
  if (stops.length < 2) return [];
  const geo = geometryByRoute?.[route.id] || null;
  const dirs = route.loop
    ? [{ stops, geo }]
    : [{ stops, geo }, { stops: [...stops].reverse(), geo: reverseGeometry(geo) }];
  const out = [];
  dirs.forEach(({ stops: dirStops, geo: dirGeo }, di) => {
    const path = buildPath(dirStops, dirGeo);
    if (path.totalSec <= 0) return;
    const hw = headwayMin(minutesOfDay);
    const firstDep = Math.max(SERVICE_START_MIN, minutesOfDay - path.totalSec / 60 - hw);
    for (let dep = Math.ceil((firstDep - SERVICE_START_MIN) / hw) * hw + SERVICE_START_MIN;
         dep <= Math.min(minutesOfDay, SERVICE_END_MIN); dep += hw) {
      const elapsed = (minutesOfDay - dep) * 60;
      const pos = positionAt(path, elapsed);
      if (pos) out.push({ routeId: route.id, direction: di, departedMin: dep, ...pos,
        destination: dirStops[dirStops.length - 1].name,
        origin: dirStops[0].name, totalKm: path.totalKm, totalSec: path.totalSec,
        elapsedSec: elapsed, path });
    }
  });
  return out;
}
export function istMinutes(date = new Date()) {
  const ist = new Date(date.getTime() + (5.5 * 60 + date.getTimezoneOffset()) * 60000);
  return ist.getHours() * 60 + ist.getMinutes() + ist.getSeconds() / 60 +
    ist.getMilliseconds() / 60000;
}
export function serviceRunning(minutesOfDay) {
  return minutesOfDay >= SERVICE_START_MIN && minutesOfDay <= SERVICE_END_MIN;
}
export function fareEstimate(km) {
  if (km <= 3) return 5; if (km <= 6) return 10; if (km <= 10) return 15;
  if (km <= 15) return 20; return 25;
}
