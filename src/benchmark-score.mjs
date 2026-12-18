// Vendor-neutral benchmark aggregation; no fabricated performance measurements.
export function scoreRuns(runs) {
 if(!Array.isArray(runs))throw Error("invalid_runs");
 const groups=new Map();
 for(const r of runs){
  if(!r||typeof r.system!=="string"||!r.system||typeof r.taskId!=="string"||!r.taskId||
     typeof r.passed!=="boolean"||!Number.isFinite(r.durationMs)||r.durationMs<0||
     !Number.isFinite(r.costMinor)||r.costMinor<0)throw Error("invalid_run");
  const key=r.system+"\u0000"+(r.category??"all");
  const g=groups.get(key)??{system:r.system,category:r.category??"all",runs:[],taskIds:new Set()};
  if(g.taskIds.has(r.taskId))throw Error("duplicate_task");
  g.taskIds.add(r.taskId);g.runs.push(r);groups.set(key,g);
 }
 return [...groups.values()].map(g=>{
  const times=g.runs.map(x=>x.durationMs).sort((a,b)=>a-b);
  const median=times.length%2?times[(times.length-1)/2]:(times[times.length/2-1]+times[times.length/2])/2;
  return {system:g.system,category:g.category,sampleSize:g.runs.length,
   passRate:g.runs.filter(x=>x.passed).length/g.runs.length,
   medianMs:median,totalCostMinor:g.runs.reduce((s,x)=>s+x.costMinor,0)};
 });
}
export function comparable(a,b){
 return a.category===b.category&&a.sampleSize===b.sampleSize&&a.sampleSize>0;
}
