// Estimated-position engine. Deterministic: same timestamp -> same positions.
// Model: buses depart each terminal every headway minutes during service
// hours, travel the key-station polyline at AVG_SPEED_KMH, dwell DWELL_SEC
// at intermediate stations. Positions are estimates, never live GPS.
export const AVG_SPEED_KMH = 18;      // typical BRTS commercial speed assumption
export const DWELL_SEC = 25;
export const SERVICE_START_MIN = 360; // 06:00 IST (approximate, varies by route)
export const SERVICE_END_MIN = 1320;  // 22:00 IST (approximate)
export function headwayMin(minutesOfDay){
  const peak = (minutesOfDay>=420 && minutesOfDay<660) || (minutesOfDay>=1020 && minutesOfDay<1260);
  return peak ? 7.5 : 15; // midpoints of reported 5-10 peak / 10-20 off-peak
}
export function haversineKm(a,b){
  const R=6371, dLa=(b.lat-a.lat)*Math.PI/180, dLo=(b.lon-a.lon)*Math.PI/180;
  const s=Math.sin(dLa/2)**2+Math.cos(a.lat*Math.PI/180)*Math.cos(b.lat*Math.PI/180)*Math.sin(dLo/2)**2;
  return 2*R*Math.asin(Math.sqrt(s));
}
// Build timed segments for an ordered list of stations that have coordinates.
export function buildPath(stations){
  const pts = stations.filter(s=>s.lat!=null);
  const segs=[]; let dist=0, time=0;
  for(let i=0;i<pts.length-1;i++){
    const d=haversineKm(pts[i],pts[i+1]);
    const travelSec=d/AVG_SPEED_KMH*3600;
    segs.push({from:pts[i],to:pts[i+1],distKm:d,startSec:time,endSec:time+travelSec});
    dist+=d; time+=travelSec+(i<pts.length-2?DWELL_SEC:0);
  }
  return {pts,segs,totalKm:dist,totalSec:time};
}
export function positionAt(path, elapsedSec){
  if(elapsedSec<0||elapsedSec>path.totalSec||!path.segs.length) return null;
  for(const seg of path.segs){
    if(elapsedSec<=seg.endSec){
      const f=seg.endSec===seg.startSec?0:(elapsedSec-seg.startSec)/(seg.endSec-seg.startSec);
      return {lat:seg.from.lat+(seg.to.lat-seg.from.lat)*f,
              lon:seg.from.lon+(seg.to.lon-seg.from.lon)*f,
              fromStation:seg.from,toStation:seg.to,
              etaNextSec:Math.max(0,seg.endSec-elapsedSec),dwelling:false};
    }
    if(elapsedSec<seg.endSec+DWELL_SEC && seg!==path.segs[path.segs.length-1]){
      return {lat:seg.to.lat,lon:seg.to.lon,fromStation:seg.to,toStation:seg.to,
              etaNextSec:0,dwelling:true};
    }
  }
  const last=path.pts[path.pts.length-1];
  return {lat:last.lat,lon:last.lon,fromStation:last,toStation:last,etaNextSec:0,dwelling:true};
}
// All estimated buses on a route at a given IST minutes-of-day (float, with seconds).
export function busesOnRoute(route, stationById, minutesOfDay){
  const stops=route.stops.map(id=>stationById[id]).filter(Boolean);
  if(stops.length<2) return [];
  const dirs = route.loop ? [stops] : [stops,[...stops].reverse()];
  const out=[];
  dirs.forEach((dirStops,di)=>{
    const path=buildPath(dirStops);
    if(path.totalSec<=0) return;
    const hw=headwayMin(minutesOfDay);
    // departures from SERVICE_START every hw; include trips still running
    const firstDep=Math.max(SERVICE_START_MIN, minutesOfDay-path.totalSec/60-hw);
    for(let dep=Math.ceil((firstDep-SERVICE_START_MIN)/hw)*hw+SERVICE_START_MIN;
        dep<=Math.min(minutesOfDay,SERVICE_END_MIN); dep+=hw){
      const elapsed=(minutesOfDay-dep)*60;
      const pos=positionAt(path,elapsed);
      if(pos) out.push({routeId:route.id,direction:di,departedMin:dep,...pos,
        destination:dirStops[dirStops.length-1].name,path});
    }
  });
  return out;
}
export function istMinutes(date=new Date()){
  const ist=new Date(date.getTime()+(5.5*60+date.getTimezoneOffset())*60000);
  return ist.getHours()*60+ist.getMinutes()+ist.getSeconds()/60;
}
export function serviceRunning(minutesOfDay){
  return minutesOfDay>=SERVICE_START_MIN && minutesOfDay<=SERVICE_END_MIN;
}
export function fareEstimate(km){
  if(km<=3) return 5; if(km<=6) return 10; if(km<=10) return 15;
  if(km<=15) return 20; return 25;
}
