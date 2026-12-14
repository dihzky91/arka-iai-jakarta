// Administrative boundaries by Cahya DSN, MIT (see docs/attendance/wilayah-LICENSE.txt).
// Only public region files are requested. Never send a GPS point or user information.
type Point = [number,number];
type Ring = Point[];
type Area = {code:string; name:string; polygons:Ring[][]; box:number[]};
const root = "https://raw.githubusercontent.com/cahyadsn/wilayah_boundaries/2c0d8c791af7ca55ee06d17b8f34813e8e6bf1b1/db/";
export function parseAreas(raw:string) {
  const areas:Area[]=[];
  for (const line of raw.split("\n")) {
    const row = line.match(/^\s*\('([\d.]+)','((?:[^']|'')*)',[^,]+,[^,]+,'(\[.*\])'\)/);
    if (!row) continue;
    try {
      const shape=JSON.parse(row[3]!);
      const polygons:Ring[][]=typeof shape[0][0]==="number" ? [[shape]] :
        typeof shape[0][0][0]==="number" ? [shape] : shape;
      let south=90,north=-90,west=180,east=-180;
      for (const poly of polygons) for(const [lat,lng] of poly[0]!) {
        south=Math.min(lat,south);north=Math.max(lat,north);
        west=Math.min(lng,west);east=Math.max(lng,east);
      }
      areas.push({code:row[1]!,name:row[2]!.replaceAll("''","'"),polygons,box:[south,north,west,east]});
    } catch { continue; }
  }
  return areas;
}
function inside(ring:Ring,y:number,x:number) {
  let hit=false;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const [a,b]=ring[i]!,[c,d]=ring[j]!;
    if((a>y)!==(c>y) && x < (d-b)*(y-a)/(c-a)+b) hit=!hit;
  }
  return hit;
}
export function locate(areas:Area[],y:number,x:number) {
  return areas.find(({box,polygons})=>y>=box[0]! && y<=box[1]! && x>=box[2]! && x<=box[3]! &&
    polygons.some(p=>inside(p[0]!,y,x) && !p.slice(1).some(r=>inside(r,y,x))));
}
const cache=new Map<string,Promise<Area[]>>();
function load(level:string,code:string) {
  const path=level+"/"+(level==="kel"?code.slice(0,2)+"/":"")+"wilayah_boundaries_"+level+"_"+code+".sql";
  const prev=cache.get(path);
  if(prev) return prev;
  if(cache.size>=48) cache.delete(cache.keys().next().value!);
  const task=fetch(root+path,{cache:"force-cache",signal:AbortSignal.timeout(3000)})
    .then(async r=>r.ok?parseAreas(await r.text()):[]).catch(()=>[] as Area[]);
  cache.set(path,task);
  void task.then(rows=>{if(!rows.length) cache.delete(path);});
  return task;
}
export async function areaName(y:number,x:number) {
  const local=y>=-8 && y<=-5 && x>=105 && x<110;
  const cities=local?await Promise.all(["31","32","36"].map(k=>load("kab",k))):[];
  let city=cities.map(c=>locate(c,y,x)).find(Boolean);
  if(!city) {
    const provinces=await Promise.all(Array.from({length:8},(_,i)=>load("prov",String(i+1))));
    const province=provinces.map(c=>locate(c,y,x)).find(Boolean);
    if(province) city=locate(await load("kab",province.code),y,x);
  }
  if(!city) return "Wilayah belum teridentifikasi";
  const [villages,districts]=await Promise.all([load("kel",city.code),load("kec",city.code.slice(0,2))]);
  const village=locate(villages,y,x);
  const district=village?districts.find(d=>d.code===village.code.slice(0,8)):locate(districts,y,x);
  return [village?.name,district?.name,city.name].filter(Boolean).join(", ");
}
