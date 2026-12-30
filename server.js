import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { busesOnRoute, istMinutes, serviceRunning, buildPath, haversineKm, fareEstimate } from './src/engine.js';
import { olaUpstreamUrl, rewriteOlaJson, isJsonPath } from './src/ola-proxy.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const data = JSON.parse(fs.readFileSync(path.join(root,'data/network.json'),'utf8'));
const stationById = Object.fromEntries(data.stations.map(s=>[s.id,s]));
let geometry={routes:{}};
try{geometry=JSON.parse(fs.readFileSync(path.join(root,'data/geometry.json'),'utf8'));}catch{}
const MIME={'.html':'text/html','.css':'text/css','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.png':'image/png'};

function json(res,obj,code=200){res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(obj));}

export function plan(fromId,toId){
  const results=[];
  for(const r of data.routes){
    const i=r.stops.indexOf(fromId), j=r.stops.indexOf(toId);
    if(i<0||j<0||i===j) continue;
    const slice=r.stops.slice(Math.min(i,j),Math.max(i,j)+1).map(id=>stationById[id]);
    const pathKm=buildPath(slice).totalKm;
    results.push({route:r.id,from:stationById[fromId].name,to:stationById[toId].name,
      direction:j>i?r.to:r.from,keyStationsBetween:Math.abs(j-i)-1,
      approxKm:Math.round(pathKm*10)/10,
      approxMinutes:Math.round(pathKm/18*60)+Math.abs(j-i),
      fareEstimateInr:fareEstimate(pathKm),
      note:'Estimate from key-station geometry; actual stops, time and fare may differ.'});
  }
  return results.sort((a,b)=>a.approxMinutes-b.approxMinutes);
}


async function olaProxy(req,res,url){
  const key=process.env.OLA_MAPS_API_KEY;
  if(!key) return json(res,{error:'Ola Maps not configured'},503);
  const upstream=olaUpstreamUrl(url.pathname,url.searchParams,key);
  if(!upstream) return json(res,{error:'Not allowed'},403);
  try{
    const r=await fetch(upstream,{headers:{'User-Agent':'surat-brts-live'}});
    const type=r.headers.get('content-type')||'application/octet-stream';
    const cache=isJsonPath(url.pathname)?'public,max-age=3600':'public,max-age=86400,immutable';
    if(isJsonPath(url.pathname)){
      const text=await r.text();
      const host=req.headers.host||'surat-brts-live.vercel.app';
      const proto=req.headers['x-forwarded-proto']||(host.startsWith('localhost')||host.startsWith('127.')?'http':'https');
      const origin=proto+'://'+host;
      res.writeHead(r.status,{'Content-Type':type,'Cache-Control':cache});
      return res.end(rewriteOlaJson(text,origin));
    }
    const buf=Buffer.from(await r.arrayBuffer());
    res.writeHead(r.status,{'Content-Type':type,'Cache-Control':cache});
    return res.end(buf);
  }catch{ return json(res,{error:'Ola Maps upstream failed'},502); }
}

const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://x');
  if(url.pathname.startsWith('/api/ola/')) return olaProxy(req,res,url);
  if(url.pathname==='/api/map-config') return json(res,process.env.OLA_MAPS_API_KEY
    ? {provider:'ola',style:'/api/ola/tiles/vector/v1/styles/default-dark-standard/style.json'}
    : {provider:'fallback'});
  if(url.pathname==='/api/routes') return json(res,{routes:data.routes,service:data.service});
  if(url.pathname==='/api/stations') return json(res,{stations:data.stations});
  if(url.pathname==='/api/status'){
    const mins=istMinutes();
    const buses=data.routes.filter(r=>r.type==='brts')
      .flatMap(r=>busesOnRoute(r,stationById,mins,geometry.routes))
      .map(({path,...b})=>({...b,fromStation:b.fromStation.name,toStation:b.toStation.name,estimated:true}));
    return json(res,{istMinutes:mins,serviceRunning:serviceRunning(mins),
      estimatedBusCount:buses.length,buses,
      disclaimer:'Estimated positions from frequency model — not live GPS.'});
  }
  if(url.pathname==='/api/plan'){
    const f=url.searchParams.get('from'),t=url.searchParams.get('to');
    if(!stationById[f]||!stationById[t]) return json(res,{error:'Unknown station id'},400);
    return json(res,{options:plan(f,t)});
  }
  if(url.pathname==='/api/health') return json(res,{ok:true,routes:data.routes.length,stations:data.stations.length});
  const aliases={'/':'public/index.html','/network.json':'data/network.json',
    '/geometry.json':'data/geometry.json','/engine.js':'src/engine.js'};
  let file=aliases[url.pathname]||('public'+url.pathname);
  if(url.pathname.startsWith('/src/')||url.pathname.startsWith('/data/')) file=url.pathname.slice(1);
  const full=path.join(root,file);
  if(!full.startsWith(root)||!fs.existsSync(full)||fs.statSync(full).isDirectory()){
    res.writeHead(404,{'Content-Type':'text/plain'});return res.end('Not found');
  }
  res.writeHead(200,{'Content-Type':MIME[path.extname(full)]||'application/octet-stream'});
  fs.createReadStream(full).pipe(res);
});
if(process.argv[1]===fileURLToPath(import.meta.url)){
  const port=process.env.PORT||3000;
  server.listen(port,()=>console.log('Surat BRTS Live on http://localhost:'+port));
}
export default server;
