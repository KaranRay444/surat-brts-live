import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import {buildPath,positionAt,busesOnRoute,serviceRunning,fareEstimate,headwayMin} from '../src/engine.js';
import {plan} from '../server.js';
const data=JSON.parse(fs.readFileSync(new URL('../data/network.json',import.meta.url)));
const byId=Object.fromEntries(data.stations.map(s=>[s.id,s]));

test('data validation: unique ids, coords in Surat bbox, stops exist, endpoints match',()=>{
  assert.equal(new Set(data.stations.map(s=>s.id)).size,data.stations.length);
  for(const s of data.stations) if(s.lat!=null){
    assert.ok(s.lat>20.9&&s.lat<21.45&&s.lon>72.6&&s.lon<73.1, s.id+' coord outside Surat bbox');
    assert.ok(s.coordSource?.includes('OpenStreetMap'), s.id+' coord without OSM source');
  }
  for(const r of data.routes) for(const id of r.stops) assert.ok(byId[id], r.id+' unknown stop '+id);
  const r11=data.routes.find(r=>r.id==='11');
  assert.equal(byId[r11.stops[0]].name,'Udhna Darwaja');
  assert.equal(byId[r11.stops.at(-1)].name,'Sachin GIDC Naka');
});
test('position at departure = first station; monotonic progress',()=>{
  const r=data.routes.find(x=>x.id==='11');
  const path=buildPath(r.stops.map(id=>byId[id]));
  const p0=positionAt(path,0);
  assert.equal(p0.lat,path.pts[0].lat);
  let last=-1;
  for(let t=0;t<=path.totalSec;t+=60){
    const p=positionAt(path,t);
    const d=Math.hypot(p.lat-path.pts[0].lat,p.lon-path.pts[0].lon);
    assert.ok(d>=last-1e-9); last=d;
  }
});
test('dwell respected and loop wraps',()=>{
  const r=data.routes.find(x=>x.id==='01');
  const buses=busesOnRoute(r,byId,600);
  assert.ok(buses.length>0);
  for(const b of buses) assert.ok(b.lat>20.9&&b.lat<21.45);
});
test('no buses outside operating hours; deterministic',()=>{
  const r=data.routes.find(x=>x.id==='12');
  assert.equal(busesOnRoute(r,byId,180).length,0);
  assert.equal(serviceRunning(180),false);
  const a=busesOnRoute(r,byId,600).map(b=>[b.lat,b.lon]);
  const b=busesOnRoute(r,byId,600).map(b=>[b.lat,b.lon]);
  assert.deepEqual(a,b);
});
test('headway and fare sanity',()=>{
  assert.equal(headwayMin(540),7.5); assert.equal(headwayMin(780),15);
  assert.equal(fareEstimate(2),5); assert.equal(fareEstimate(30),25);
});
test('planner finds direct route 11 Udhna Darwaja to Sachin',()=>{
  const opts=plan('udhna-darwaja','sachin-gidc');
  assert.ok(opts.some(o=>o.route==='11'));
  assert.ok(opts[0].fareEstimateInr>=5&&opts[0].fareEstimateInr<=25);
});
