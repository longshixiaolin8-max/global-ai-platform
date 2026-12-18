// UTC billing calendar. All timestamps are instants; plan configuration is server trusted.
const DAY=86400000;
function date(value) {
 const d=new Date(value);
 if (!Number.isFinite(d.getTime())) throw new RangeError("invalid_timestamp");
 return d;
}
function iso(ms){return new Date(ms).toISOString();}
export function usagePeriod(at, cadence, options={}) {
 const d=date(at), t=d.getTime();
 if(cadence==="calendar_week") {
   const weekday=(d.getUTCDay()+6)%7; // Monday 00:00 UTC
   const start=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()-weekday);
   return {start:iso(start),endExclusive:iso(start+7*DAY),cadence};
 }
 if(cadence==="calendar_month") {
   const start=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1);
   return {start:iso(start),endExclusive:iso(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,1)),cadence};
 }
 if(cadence==="rolling_week") {
   const anchor=date(options.anchor);
   if(t<anchor.getTime()) throw new RangeError("before_anchor");
   const n=Math.floor((t-anchor.getTime())/(7*DAY));
   const start=anchor.getTime()+n*7*DAY;
   return {start:iso(start),endExclusive:iso(start+7*DAY),cadence};
 }
 if(cadence==="billing_month") {
   const anchor=date(options.anchor);
   if(t<anchor.getTime()) throw new RangeError("before_anchor");
   const day=anchor.getUTCDate();
   function boundary(offset) {
     const y=anchor.getUTCFullYear(),m=anchor.getUTCMonth()+offset;
     const first=Date.UTC(y,m,1,anchor.getUTCHours(),anchor.getUTCMinutes(),anchor.getUTCSeconds(),anchor.getUTCMilliseconds());
     const last=new Date(Date.UTC(y,m+1,0)).getUTCDate();
     return first+(Math.min(day,last)-1)*DAY;
   }
   let n=(d.getUTCFullYear()-anchor.getUTCFullYear())*12+d.getUTCMonth()-anchor.getUTCMonth();
   if(boundary(n)>t)n--;
   return {start:iso(boundary(n)),endExclusive:iso(boundary(n+1)),cadence};
 }
 throw new RangeError("unsupported_cadence");
}
export function usageSummary(events,at,config) {
 const {cadence,limitUnits,anchor}=config??{};
 if(!Number.isSafeInteger(limitUnits)||limitUnits<0)throw new RangeError("invalid_limit");
 const period=usagePeriod(at,cadence,{anchor});
 let usedUnits=0;
 for(const event of events) {
   if(!Number.isSafeInteger(event.units)||event.units<0)throw new RangeError("invalid_usage");
   const instant=date(event.at).toISOString();
   if(instant>=period.start&&instant<period.endExclusive) {
     usedUnits+=event.units;
     if(!Number.isSafeInteger(usedUnits))throw new RangeError("usage_overflow");
   }
 }
 return {...period,limitUnits,usedUnits,remainingUnits:Math.max(0,limitUnits-usedUnits),
   utilizationPercent:limitUnits===0?(usedUnits>0?100:0):Math.min(100,Math.round(usedUnits/limitUnits*100))};
}
