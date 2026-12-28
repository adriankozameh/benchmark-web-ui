import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BenchmarkApi, BenchmarkApiError } from '../../../packages/api/src/index.ts';

test('disease endpoints use encoded station scope, bearer authorization and abort signals', async () => {
  const original = globalThis.fetch, calls = [], signal = new AbortController().signal;
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return new Response(JSON.stringify(url.endsWith('/models') ? [] : { models: {} }), { status: 200 });
  };
  try {
    const api = new BenchmarkApi('https://api.example.com', async () => 'access-token');
    await api.getStationDiseaseModels('org/a', 'station b', signal);
    await api.getStationDiseaseSettings('org/a', 'station b', signal);
    assert.equal(calls[0].url, 'https://api.example.com/api/v1/organizations/org%2Fa/stations/station%20b/diseases/models');
    assert.equal(calls[1].url, 'https://api.example.com/api/v1/organizations/org%2Fa/stations/station%20b/diseases/settings');
    assert.equal(calls[0].options.headers.get('Authorization'), 'Bearer access-token');
    assert.equal(calls[0].options.signal, signal);
  } finally { globalThis.fetch = original; }
});

test('summaries and detailed charts use separate includeSeries requests with bounded windows', async () => {
  const original = globalThis.fetch, urls = [];
  globalThis.fetch = async url => {
    urls.push(new URL(url));
    return new Response(JSON.stringify({ organizationId: 'org', stationId: 'station', results: [] }));
  };
  try {
    const api = new BenchmarkApi('https://api.example.com', async () => 'token');
    await api.getStationDiseases('org', 'station');
    await api.getStationDiseases('org', 'station', { days: 15, historyDays: 90, includeSeries: true });
    assert.equal(urls[0].searchParams.get('includeSeries'), 'false');
    assert.equal(urls[0].searchParams.get('days'), '7');
    assert.equal(urls[1].searchParams.get('includeSeries'), 'true');
    assert.equal(urls[1].searchParams.get('historyDays'), '90');
    await assert.rejects(api.getStationDiseases('org', 'station', { days: 16 }));
    await assert.rejects(api.getStationDiseases('org', 'station', { historyDays: 367 }));
    assert.equal(urls.length, 2);
  } finally { globalThis.fetch = original; }
});

test('a response for a different organization or station is rejected', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ organizationId: 'other', stationId: 'station' }));
  try {
    const api = new BenchmarkApi('https://api.example.com', async () => 'token');
    await assert.rejects(api.getStationDiseases('org', 'station'), /does not match/);
  } finally { globalThis.fetch = original; }
});

test('saving settings performs a scoped PUT and preserves the complete payload', async () => {
  const original = globalThis.fetch;
  let request;
  const settings = { modelIds: ['almond_alternaria_dsv'], seasonStart: '2026-12-01',
    wetnessRhThreshold: 90, wetnessRainThresholdMm: .2, models: { almond_alternaria_dsv: { threshold: 12 } } };
  globalThis.fetch = async (url, options) => {
    request = { url, options };
    return new Response(JSON.stringify(settings));
  };
  try {
    const api = new BenchmarkApi('https://api.example.com', async () => 'token');
    assert.deepEqual(await api.saveStationDiseaseSettings('org', 'station', settings), settings);
    assert.ok(request.url.endsWith('/organizations/org/stations/station/diseases/settings'));
    assert.equal(request.options.method, 'PUT');
    assert.deepEqual(JSON.parse(request.options.body), settings);
  } finally { globalThis.fetch = original; }
});

for (const status of [401, 403, 404, 503]) test(`disease HTTP ${status} retains its status for UI handling`, async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ message: 'Unavailable' }), { status });
  try {
    const api = new BenchmarkApi('https://api.example.com', async () => 'token');
    await assert.rejects(api.getStationDiseases('org', 'station'), error => error instanceof BenchmarkApiError && error.status === status);
  } finally { globalThis.fetch = original; }
});
