/** Public Codex reset-credit calendar. This reader never receives account data. */
import {z} from 'zod';

export const AIHOT = Object.freeze({
  id: 'aihot-codex-resets',
  name: 'AIHOT',
  url: 'https://aihot.news/codex-reset',
  kind: 'public-calendar',
});
const API = 'https://aihot.news/api/v1/codex-resets';
export const SIGNAL_TTL_MS = 15 * 60_000;
const BACKOFF_MS = 60_000;
const UPSTREAM_STALE_MS = 6 * 3600_000;
const MAX_BYTES = 1024 * 1024;
const iso = n => new Date(n).toISOString();
const timestamp = z.iso.datetime({offset: true});
const validTime = value => timestamp.safeParse(value).success && Number.isFinite(Date.parse(value));

function sourceError(code) {
  return Object.assign(new Error(code), {code});
}

function cardWindow(event) {
  const range = event.estimate ?? event.schedule;
  if (range == null) return null;
  if (typeof range !== 'object' || !('from' in range) || !('through' in range)) {
    throw sourceError('SOURCE_FORMAT');
  }
  const {from, through} = range;
  // A deadline alone is not an exact issue time.
  if (from == null || through == null) return null;
  if (!validTime(from) || !validTime(through) || Date.parse(from) > Date.parse(through)) {
    throw sourceError('SOURCE_FORMAT');
  }
  return {
    earliestAt: iso(Date.parse(from)),
    latestAt: iso(Date.parse(through)),
    timeZone: 'Asia/Shanghai',
    timeBasis: 'explicit-source',
    windowSource: event.estimate ? 'estimate' : 'schedule',
  };
}

function originalPost(event) {
  if (!Array.isArray(event.posts)) return null;
  const url = event.posts.find(post => post?.action === 'announce')?.url ?? event.posts[0]?.url;
  return typeof url === 'string' && /^https:\/\/x\.com\/\w{1,30}\/status\/\d{1,24}$/.test(url) ? url : null;
}

export function parseAihot(data, now = Date.now()) {
  if (data?.schemaVersion !== 1 || data.timezone !== 'Asia/Shanghai' ||
      !Array.isArray(data.events) || data.count !== data.events.length || !validTime(data.checkedAt)) {
    throw sourceError('SOURCE_FORMAT');
  }
  const clockLimit = now + 5 * 60_000;
  if (Date.parse(data.checkedAt) > clockLimit) throw sourceError('SOURCE_FUTURE_TIMESTAMP');
  const predictions = [];
  const deadlines = [];
  for (const event of data.events) {
    if (!event || !['direct_reset', 'reset_credit'].includes(event.type)) throw sourceError('SOURCE_FORMAT');
    const display = event.presentation;
    if (event.type !== 'reset_credit' || display?.formUnclear ||
        (display?.formUnclear == null && display?.kindExplicit === false)) continue;
    if (!['announced','confirmed'].includes(event.status)) throw sourceError('SOURCE_FORMAT');
    if (event.createdAt != null && !validTime(event.createdAt)) throw sourceError('SOURCE_FORMAT');
    if (Date.parse(event.createdAt) > clockLimit) throw sourceError('SOURCE_FUTURE_TIMESTAMP');

    const scope = display?.scopeKnown && typeof display.scopeLabel === 'string'
      ? display.scopeLabel.replace(/[\u0000-\u001f]/g,' ').slice(0,120) : null;
    // A published redemption cutoff can outlive the rollout by several weeks.
    if (validTime(display?.redeemBefore) && !display.redeemExpired && Date.parse(display.redeemBefore) > now) {
      deadlines.push({redeemBefore: iso(Date.parse(display.redeemBefore)), scope});
    }
    if (event.status !== 'announced' || event.confirmedAt || event.occurredOn || display?.redeemExpired ||
        display?.expired || display?.receipt || ['confirmed','expired_unconfirmed','likely_completed'].includes(display?.status) ||
        (display?.phase && !['announced','in_progress'].includes(display.phase))) continue;

    const prediction = cardWindow(event);
    if (prediction && Date.parse(prediction.latestAt) <= now) continue;
    if (!prediction) {
      const end = event.estimate?.through ?? event.schedule?.through;
      if (end && Date.parse(end) <= now) continue;
    }
    if (typeof event.id !== 'string' || !/^[\w.-]{1,160}$/.test(event.id)) throw sourceError('SOURCE_FORMAT');
    predictions.push({
      id: event.id,
      sourceId: AIHOT.id,
      status: prediction?.windowSource === 'estimate' ? 'hint' : 'announced',
      verification: 'secondary-only',
      signal: {
        publishedAt: event.createdAt ?? null,
        originalUrl: originalPost(event),
        evidenceUrl: AIHOT.url,
        attribution: AIHOT.name,
        scope,
        prediction,
      },
    });
  }
  deadlines.sort((a,b) => Date.parse(a.redeemBefore) - Date.parse(b.redeemBefore));
  return {
    provider: AIHOT, upstreamCheckedAt: data.checkedAt, predictions, deadlines,
    partial: data.monitor != null && data.monitor.status !== 'healthy',
  };
}

async function readBody(response) {
  if (Number(response.headers.get('content-length')) > MAX_BYTES) {
    await response.body?.cancel();
    throw sourceError('SOURCE_SIZE');
  }
  if (!response.body) throw sourceError('SOURCE_FORMAT');
  const chunks = [];
  let total = 0;
  for await (const chunk of response.body) {
    total += chunk.byteLength;
    if (total > MAX_BYTES) throw sourceError('SOURCE_SIZE');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
  } catch {
    throw sourceError('SOURCE_FORMAT');
  }
}

// Use the full calendar so older credits with a future redemption deadline remain visible.
export function createAihotProvider({fetchImpl = fetch, now = Date.now} = {}) {
  let etag;
  let lastResult;
  async function read() {
    const headers = {Accept:'application/json', 'User-Agent':'aihot-api/2.0.0'};
    if (etag) headers['If-None-Match'] = etag;
    const response = await fetchImpl(API, {
      method:'GET', headers, redirect:'error', credentials:'omit', referrerPolicy:'no-referrer',
      signal: AbortSignal.timeout(12_000),
    });
    if (response.status === 304 && etag && lastResult) return lastResult;
    if (!response.ok) {
      await response.body?.cancel();
      const error = sourceError('SOURCE_HTTP');
      const retry = response.headers.get('retry-after');
      if (response.status === 429 && retry) {
        error.retryAt = /^\d+$/.test(retry) ? now() + Number(retry) * 1000 : Date.parse(retry);
      }
      throw error;
    }
    lastResult = parseAihot(await readBody(response), now());
    etag = response.headers.get('etag');
    return lastResult;
  }
  return {...AIHOT, read};
}

function compareWindows(a, b) {
  const startA = Date.parse(a.signal.prediction?.earliestAt) || Infinity;
  const startB = Date.parse(b.signal.prediction?.earliestAt) || Infinity;
  return startA - startB || Date.parse(b.signal.publishedAt) - Date.parse(a.signal.publishedAt);
}

export function createResetSignalReader({
  now = Date.now, providers = [createAihotProvider({now})],
  ttlMs = SIGNAL_TTL_MS, backoffMs = BACKOFF_MS,
} = {}) {
  const cache = new Map();
  let inflight = null;

  function render() {
    const at = now();
    const sources = [];
    const predictions = [];
    for (const provider of providers) {
      const state = cache.get(provider.id) || {};
      const data = state.data;
      const old = data && at - Date.parse(data.upstreamCheckedAt) > UPSTREAM_STALE_MS;
      const stale = !!state.error || !!old || !!data?.partial || !state.checkedAt ||
        at - Date.parse(state.checkedAt) > ttlMs;
      sources.push({
        id: provider.id, name: provider.name, url: provider.url,
        status: state.error ? 'error' : stale ? 'stale' : 'ok',
        checkedAt: state.checkedAt ?? null, lastAttemptAt: state.lastAttemptAt ?? null,
        upstreamCheckedAt: data?.upstreamCheckedAt ?? null,
        ...(state.error && {errorCode:state.error}),
        ...(data?.partial && {partial:true}),
      });
      for (const item of data?.predictions ?? []) {
        const expired = Date.parse(item.signal.prediction?.latestAt) <= at;
        predictions.push({...item, sourceId:provider.id, sourceStale:stale, expired});
      }
    }
    predictions.sort(compareWindows);
    const chosen = predictions.find(item => !item.expired) ?? null;
    const provider = providers.find(item => item.id === chosen?.sourceId) ?? providers[0];
    const state = cache.get(provider?.id) || {};
    const failed = sources.filter(s => s.status === 'error').length;
    const partial = failed > 0 || sources.some(s => s.partial);
    return {
      schemaVersion:1, source:'reset-signal', readAt:iso(at), staleAfterMs:ttlMs,
      checkedAt:state.checkedAt ?? null, lastAttemptAt:state.lastAttemptAt ?? null,
      status:chosen?.status ?? 'unknown', verification:chosen?.verification ?? 'unavailable',
      retrieval:failed === sources.length ? 'error' : partial ? 'partial' : 'ok',
      signal:chosen?.signal ?? null, selectedSourceId:provider?.id ?? null,
      sourceProvider:provider ? {
        id:provider.id, name:provider.name, url:provider.url, kind:provider.kind,
        upstreamCheckedAt:state.data?.upstreamCheckedAt ?? null,
      } : null,
      redemption:state.data?.deadlines?.find(item => Date.parse(item.redeemBefore) > at) ?? null,
      sources, predictions,
    };
  }

  async function refresh(provider) {
    const previous = cache.get(provider.id);
    const lastAttemptAt = iso(now());
    try {
      const data = await provider.read();
      cache.set(provider.id,{data, checkedAt:iso(now()), lastAttemptAt});
    } catch (error) {
      const code = /^SOURCE_[A-Z_]+$/.test(error?.code || '') ? error.code : 'SOURCE_UNAVAILABLE';
      const retryAt = Math.max(now() + backoffMs, Number.isFinite(error?.retryAt) ? error.retryAt : 0);
      cache.set(provider.id,{...previous, lastAttemptAt, error:code, retryAt});
    }
  }

  return async ({forceRefresh = false} = {}) => {
    if (inflight) return inflight;
    const due = providers.filter(provider => {
      const state = cache.get(provider.id);
      if (!state) return true;
      if (state.error) return now() >= state.retryAt;
      return forceRefresh || now() - Date.parse(state.checkedAt) >= ttlMs;
    });
    if (!due.length) return render();
    inflight = Promise.all(due.map(refresh)).then(render);
    try { return await inflight; }
    finally { inflight = null; }
  };
}
