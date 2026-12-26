import test from 'node:test';
import assert from 'node:assert/strict';
import { UsageMeter } from '../src/v15-usage-meter.js';
test('local usage counts successful turns, deduplicates and isolates accounts',()=>{
 const m=new UsageMeter();
 try{
  const now=Date.parse('2026-12-18T12:00:00Z');
  const event={account:'alice',conversation:'c1',revision:1,mode:'local',occurred:now};
  m.record(event);m.record(event);
  m.record({...event,revision:2,mode:'demo'});
  m.record({...event,account:'bob'});
  assert.equal(m.summary('alice',now).weekly.local,1);
  assert.equal(m.summary('alice',now).monthly.demo,1);
  assert.equal(m.summary('bob',now).weekly.demo,0);
  assert.equal(m.summary('alice',now).paidProviderUsageAvailable,false);
 }finally{m.close();}
});
test('local usage fails closed for invalid data',()=>{
 const m=new UsageMeter();
 try{assert.throws(()=>m.record({account:'a',conversation:'c',revision:-1,mode:'local'}));}
 finally{m.close();}
});
test('future events are excluded and UTC week starts Monday',()=>{
 const m=new UsageMeter();
 try {
  const sunday=Date.parse('2026-12-20T23:59:59Z');
  m.record({account:'a',conversation:'c',revision:1,mode:'demo',occurred:sunday});
  m.record({account:'a',conversation:'c',revision:2,mode:'local',occurred:sunday+1000});
  assert.equal(m.summary('a',sunday).weekly.demo,1);
  assert.equal(m.summary('a',sunday).weekly.local,0);
  const monday=sunday+1000;
  assert.equal(m.summary('a',monday).weekly.demo,0);
  assert.equal(m.summary('a',monday).weekly.local,1);
 }finally{m.close();}
});

test('idempotent replay accepted, conflicting revision rejected without corrupting counts',()=>{
 const m=new UsageMeter();
 try {
  const event={account:'alice',conversation:'c1',revision:1,mode:'local',occurred:1000};
  m.record(event);m.record(event);
  assert.throws(()=>m.record({...event,mode:'demo'}),/Conflicting/);
  assert.throws(()=>m.record({...event,occurred:1001}),/Conflicting/);
  // The original event is kept exactly once; the rejected 'demo' revision adds nothing.
  const {weekly,monthly}=m.summary('alice',2000);
  assert.equal(monthly.local,1);
  assert.equal(weekly.local,1);
  assert.equal(monthly.demo,0);
  assert.equal(weekly.demo,0);
 } finally {m.close();}
});
test('reject out-of-range dates rather than crashing during ISO serialization',()=>{
 const m=new UsageMeter();
 try {
  assert.throws(()=>m.record({account:'a',conversation:'c',revision:1,mode:'demo',occurred:8640000000000001}));
  assert.throws(()=>m.summary('a',8640000000000001));
 } finally {m.close();}
});
