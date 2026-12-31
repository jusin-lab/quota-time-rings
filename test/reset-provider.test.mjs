import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AIHOT, parseAihot, createAihotProvider, createResetSignalReader, SIGNAL_TTL_MS} from '../src/reset-provider.mjs';

const now = Date.parse('2026-11-11T11:00:00Z');
const range = {from:'2026-11-12T08:00:00+08:00', through:'2026-11-12T12:00:00+08:00'};
const card = {
  id:'credit-12', type:'reset_credit', status:'announced', createdAt:'2026-11-11T09:00:00+08:00',
  estimate:{...range, basis:'model'}, presentation:{phase:'announced', formUnclear:false},
  posts:[{action:'announce',url:'https://x.com/example/status/123',text:'untrusted post'}],
};
const calendar = (...events) => ({
  schemaVersion:1, timezone:'Asia/Shanghai', checkedAt:'2026-11-11T10:03:00Z', count:events.length, events,
});
const record = () => parseAihot(calendar(card),now);
const provider = fetchImpl => createAihotProvider({fetchImpl, now:()=>now});

test('reads only the AIHOT credit estimate and preserves both bounds', () => {
  const {predictions} = parseAihot(calendar(
    {...card,type:'direct_reset'}, {...card,presentation:{formUnclear:true}},
    {...card,status:'confirmed'}, {...card,presentation:{phase:'received'}},
    {...card,presentation:{expired:true}}, {...card,presentation:{phase:'mostly'}},
    {...card,schedule:{...range,through:'2026-11-14T12:00:00+08:00'}},
  ),now);
  assert.equal(predictions.length,1);
  const result = predictions[0];
  assert.equal(result.signal.prediction.earliestAt,'2026-11-12T00:00:00.000Z');
  assert.equal(result.signal.prediction.latestAt,'2026-11-12T04:00:00.000Z');
  assert.equal(result.signal.prediction.windowSource,'estimate');
  assert.equal(result.signal.originalUrl,card.posts[0].url);
  assert.equal(result.signal.evidenceUrl,AIHOT.url);
  assert.equal(result.verification,'secondary-only');
  assert.ok(!JSON.stringify(result).includes('untrusted post'));
});

test('schedule fallback needs a full window and ignores untrusted links', () => {
  const announced = {...card,estimate:null,schedule:range,posts:[{url:'https://example.com/other'}]};
  const result = parseAihot(calendar(announced),now).predictions[0];
  assert.equal(result.status,'announced');
  assert.equal(result.signal.prediction.windowSource,'schedule');
  assert.equal(result.signal.originalUrl,null);
  for (const schedule of [null,{from:null,through:range.through}]) {
    assert.equal(parseAihot(calendar({...announced,schedule}),now).predictions[0].signal.prediction,null);
  }
  assert.deepEqual(parseAihot(calendar(card),Date.parse(range.through)).predictions,[]);
});

test('public redemption deadlines remain distinct from rollout and only use credit events', async () => {
  const issued = {...card,status:'confirmed',presentation:{phase:'completed',redeemBefore:range.through}};
  const automatic = {...issued,type:'direct_reset',presentation:{redeemBefore:range.from}};
  const read = createResetSignalReader({now:()=>now,providers:[provider(async()=>Response.json(calendar(automatic,issued)))]});
  const result = await read();
  assert.equal(result.signal,null);
  assert.equal(result.redemption.redeemBefore,'2026-11-12T04:00:00.000Z');
  assert.deepEqual(parseAihot(calendar(issued),Date.parse(range.through)).deadlines,[]);
});

test('rejects invalid metadata, impossible dates, reversed ranges and future scans', () => {
  for (const invalid of [{}, {...calendar(),count:1}, {...calendar(),checkedAt:null},
    calendar({...card,estimate:{from:'2026-02-30T00:00:00Z',through:range.through}}),
    calendar({...card,estimate:{from:range.through,through:range.from}})]) {
    assert.throws(()=>parseAihot(invalid,now),{code:'SOURCE_FORMAT'});
  }
  assert.throws(()=>parseAihot({...calendar(),checkedAt:range.from},now),{code:'SOURCE_FUTURE_TIMESTAMP'});
  assert.equal(parseAihot({...calendar(),monitor:{status:'delayed'}},now).partial,true);
});

test('anonymous fixed-host GET validates ETags and applies withdrawals',async()=>{
  const responses = [
    Response.json(calendar(card),{headers:{etag:'"first"'}}),
    new Response(null,{status:304}),
    Response.json(calendar()),
  ];
  const requests = [];
  const source = provider(async(url,options)=>{
    requests.push(options);
    assert.equal(url,'https://aihot.news/api/v1/codex-resets');
    assert.equal(options.method,'GET');
    assert.equal(options.credentials,'omit');
    assert.equal(options.redirect,'error');
    assert.equal(options.headers.Authorization,undefined);
    assert.equal(options.body,undefined);
    return responses.shift();
  });
  const first = await source.read();
  assert.deepEqual(await source.read(),first);
  assert.equal(requests[1].headers['If-None-Match'],'"first"');
  assert.deepEqual((await source.read()).predictions,[]);
});

test('HTTP errors, invalid JSON and oversized responses fail closed',async()=>{
  for(const [response,code] of [
    [new Response('no',{status:403}),'SOURCE_HTTP'],
    [new Response('invalid'),'SOURCE_FORMAT'],
    [new Response('x',{headers:{'content-length':2**21}}),'SOURCE_SIZE'],
    [new Response(new Uint8Array(2**20+1)),'SOURCE_SIZE'],
  ]) await assert.rejects(provider(async()=>response).read(),{code});
});

test('rate limits block forced refresh until Retry-After',async()=>{
  let at = now, calls = 0;
  const source = provider(async()=>{
    calls++;
    return new Response(null,{status:429,headers:{'retry-after':'300'}});
  });
  const read = createResetSignalReader({now:()=>at,providers:[source]});
  await read();
  at += 299000;
  await read({forceRefresh:true});
  assert.equal(calls,1);
  at += 1000;
  await read();
  assert.equal(calls,2);
});

test('nearest upcoming window wins and expired entries drop out even on a cache hit',async()=>{
  let at = now;
  const second = {...card,id:'credit-13',estimate:{from:'2026-11-13T00:00:00Z',through:'2026-11-13T04:00:00Z'}};
  const read = createResetSignalReader({now:()=>at,ttlMs:86400000,providers:[
    provider(async()=>Response.json(calendar(second,card))),
  ]});
  assert.equal((await read()).signal.prediction.earliestAt,'2026-11-12T00:00:00.000Z');
  at = Date.parse(range.through);
  assert.equal((await read()).signal.prediction.earliestAt,second.estimate.from.replace('Z','.000Z'));
});

test('reader caches successful refresh and coalesces concurrency; forced read refreshes',async()=>{
 let calls=0,at=now;const read=createResetSignalReader({now:()=>at,providers:[{...AIHOT,read:async()=>{calls++;return record();}}]});
 const [a,b]=await Promise.all([read(),read()]);assert.deepEqual(a,b);assert.equal(calls,1);await read();assert.equal(calls,1);await read({forceRefresh:true});assert.equal(calls,2);at+=SIGNAL_TTL_MS;await read();assert.equal(calls,3);
});
test('failed fetch preserves last good signal/check time, exposes failure and backs off',async()=>{
 let calls=0,at=now;const read=createResetSignalReader({now:()=>at,providers:[{...AIHOT,read:async()=>{if(++calls>1)throw Error('secret raw body');return record();}}]});
 const good=await read();at+=SIGNAL_TTL_MS;const failed=await read();assert.equal(failed.checkedAt,good.checkedAt);assert.notEqual(failed.lastAttemptAt,good.lastAttemptAt);assert.deepEqual(failed.signal,good.signal);assert.equal(failed.retrieval,'error');assert.equal(failed.sources[0].status,'error');assert.equal(failed.predictions[0].sourceStale,true);assert.ok(!JSON.stringify(failed).includes('secret'));await read({forceRefresh:true});assert.equal(calls,2);at+=60001;await read();assert.equal(calls,3);
});
test('first failed request is unknown, not a no-news success',async()=>{
 const read=createResetSignalReader({now:()=>now,providers:[{...AIHOT,read:async()=>{throw Error('403');}}]});const x=await read();assert.equal(x.signal,null);assert.equal(x.status,'unknown');assert.equal(x.checkedAt,null);assert.equal(x.retrieval,'error');
});
test('old upstream scans and past prediction ranges are explicit; do not roll forward',async()=>{
 const read=createResetSignalReader({now:()=>Date.parse('2026-11-20T10:00:00Z'),providers:[{...AIHOT,read:async()=>record()}]});const x=await read();assert.equal(x.sources[0].status,'stale');assert.equal(x.predictions[0].expired,true);assert.equal(x.signal,null);
});
test('providers retain separate forecasts and status; one failure does not erase another',async()=>{
 const other={id:'another',name:'Another',url:'https://example.com',read:async()=>{throw Error('fail');}};const read=createResetSignalReader({now:()=>now,providers:[{...AIHOT,read:async()=>record()},other]});const x=await read();assert.equal(x.sources.length,2);assert.equal(x.predictions[0].sourceId,AIHOT.id);assert.equal(x.selectedSourceId,AIHOT.id);assert.equal(x.retrieval,'partial');
});

test('partial upstream reads are visibly stale, not quietly fresh',async()=>{const read=createResetSignalReader({now:()=>now,providers:[{...AIHOT,read:async()=>({...record(),partial:true})}]});const x=await read();assert.equal(x.retrieval,'partial');assert.equal(x.sources[0].status,'stale');assert.equal(x.predictions[0].sourceStale,true);});
