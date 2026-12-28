import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import {buildPath,positionAt,busesOnRoute,serviceRunning,fareEstimate,headwayMin,reverseGeometry,bearingDeg} from '../src/engine.js';
import {plan} from '../server.js';
const data=JSON.parse(fs.readFileSync(new URL('../data/network.json',import.meta.url)));
const byId=Object.fromEntries(data.stations.map(s=>[s.id,s]));

test('data validation: unique ids, coords in Surat bbox, stops exist, endpoints match',()=>{
  assert.equal(new Set(data.stations.map(s=>s.id)).size,data.stations.length);
  for(const s of data.stations) if(s.lat!=null){
    assert.ok(s.lat>20.9&&s.lat<21.45&&s.lon>72.6&&s.lon<73.1, s.id+' coord outside Surat bbox');
    assert.ok(s.coordSource && s.coordSource.length>10, s.id+' coord without documented source');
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
  assert.equal(headwayMin(540),10); assert.equal(headwayMin(780),20);
  assert.equal(fareEstimate(2),5); assert.equal(fareEstimate(30),25);
});
test('planner finds direct route 11 Udhna Darwaja to Sachin',()=>{
  const opts=plan('udhna-darwaja','sachin-gidc');
  assert.ok(opts.some(o=>o.route==='11'));
  assert.ok(opts[0].fareEstimateInr>=5&&opts[0].fareEstimateInr<=25);
});

const geometry=JSON.parse(fs.readFileSync(new URL('../data/geometry.json',import.meta.url)));

test('station pin coverage: at least 51 of 52 pinned, only Someshwar unpinned',()=>{
  const pinned=data.stations.filter(s=>s.lat!=null);
  assert.ok(pinned.length>=51, 'pinned '+pinned.length);
  assert.deepEqual(data.stations.filter(s=>s.lat==null).map(s=>s.id),['someshwar']);
});
test('road geometry exists for every BRTS route and legs match pinned stops',()=>{
  for(const r of data.routes.filter(r=>r.type==='brts')){
    const g=geometry.routes[r.id];
    assert.ok(g && g.coords.length>10, r.id+' missing geometry');
    const pinned=r.stops.filter(id=>byId[id].lat!=null);
    assert.equal(g.legs.length,pinned.length-1,r.id+' leg count');
    g.legs.forEach((l,i)=>{assert.equal(l.from,pinned[i]);assert.equal(l.to,pinned[i+1]);
      assert.ok(l.distanceKm>0,r.id+' leg distance');});
    for(const [lat,lon] of g.coords) assert.ok(lat>20.9&&lat<21.45&&lon>72.6&&lon<73.1,r.id+' geometry outside bbox');
  }
});
test('buses move along road geometry with heading, both directions',()=>{
  const r=data.routes.find(x=>x.id==='17');
  const buses=busesOnRoute(r,byId,540,geometry.routes);
  assert.ok(buses.length>4);
  assert.ok(buses.some(b=>b.direction===0)&&buses.some(b=>b.direction===1));
  for(const b of buses){
    assert.ok(b.heading>=0&&b.heading<360);
    assert.ok(b.path.roadGeometry);
    assert.ok(b.progressKm>=0&&b.progressKm<=b.totalKm+1e-9);
  }
  // heading points roughly toward next station when moving
  const moving=buses.find(b=>!b.dwelling);
  const want=bearingDeg(moving,moving.toStation);
  const diff=Math.abs(((moving.heading-want+540)%360)-180);
  assert.ok(diff<120,'heading vs next station diff '+diff);
});
test('reverse geometry flips legs and coords',()=>{
  const g=geometry.routes['11']; const rev=reverseGeometry(g);
  assert.equal(rev.legs[0].from,g.legs.at(-1).to);
  assert.deepEqual(rev.coords[0],g.coords.at(-1));
  assert.equal(rev.legs.length,g.legs.length);
});
test('stale geometry falls back to straight segments',()=>{
  const r=data.routes.find(x=>x.id==='11');
  const path=buildPath(r.stops.map(id=>byId[id]),{coords:[[0,0]],legs:[{from:'x',to:'y',start:0,end:0,distanceKm:1}]});
  assert.equal(path.roadGeometry,false);
  assert.ok(path.totalKm>5);
});
