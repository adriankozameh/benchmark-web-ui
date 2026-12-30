import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BenchmarkApiError } from '@benchmark/api';
import { StationDiseaseStore } from '../src/components/stationDiseaseStore.ts';

const IDS = ['a', 'b', 'c'];
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

/** In-memory backend: results always follow the saved selection, like the real one. */
function setup(modelIds = null) {
  const calls = { results: [], saves: [], unauthorized: 0 };
  const server = { settings: { modelIds, seasonStart: null, models: {} }, failResults: null, saveGate: null };
  const api = {
    getStationDiseaseModels: async () => IDS.map(id => ({ id })),
    getStationDiseaseSettings: async () => server.settings,
    getStationDiseases: async (_org, _station, options) => {
      calls.results.push(options);
      if (server.failResults) throw server.failResults;
      return { generatedAt: `g${calls.results.length}`, expiresAt: new Date(Date.now() + 60_000).toISOString(),
        results: (server.settings.modelIds ?? IDS).map(id => ({ model: { id } })) };
    },
    saveStationDiseaseSettings: async (_org, _station, settings) => {
      calls.saves.push(settings);
      if (server.saveGate) await server.saveGate.promise;
      server.settings = settings;
      return settings;
    },
  };
  const store = new StationDiseaseStore(api, 'org', 'station', () => { calls.unauthorized++; });
  const shown = () => store.getState().results?.response.results.map(item => item.model.id);
  const start = async () => { store.start({ days: 7, historyDays: 30 }); void store.loadConfiguration(); await flush(); };
  return { store, server, calls, shown, start };
}

test('hide all, a subset and show all are each saved and loaded', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const { store, server, calls, shown, start } = setup();
  await start();
  assert.deepEqual(shown(), IDS);
  await store.selectModels([]); await flush();
  assert.deepEqual(server.settings.modelIds, []);
  const requests = calls.results.length;
  t.mock.timers.tick(3_600_000); await flush();
  assert.equal(calls.results.length, requests, 'nothing is polled while every model is hidden');
  await store.selectModels(['c', 'a']); await flush();
  assert.deepEqual(server.settings.modelIds, ['a', 'c']);
  assert.deepEqual(shown(), ['a', 'c']);
  await store.selectModels(null); await flush();
  assert.equal(server.settings.modelIds, null);
  assert.deepEqual(shown(), IDS);
});

test('a selection applies before the save finishes and rapid clicks save only the last one', async () => {
  const { store, server, calls, start } = setup();
  await start();
  server.saveGate = deferred();
  const saves = [store.selectModels(['a', 'b'])];
  await flush();
  saves.push(store.selectModels(['a']), store.selectModels([]), store.selectModels(['b']));
  assert.deepEqual(store.getState().pendingSelection, { modelIds: ['b'] });
  server.saveGate.resolve(); await Promise.all(saves);
  assert.deepEqual(calls.saves.map(item => item.modelIds), [['a', 'b'], ['b']]);
  assert.equal(store.getState().pendingSelection, null);
  assert.deepEqual(store.getState().configuration.settings.modelIds, ['b']);
  store.stop();
});

test('a failed selection save returns to the saved models and reports the error', async () => {
  const { store, server, start } = setup(['a']);
  await start();
  server.saveGate = deferred(); server.saveGate.reject(new BenchmarkApiError(403, 'No access', null));
  await store.selectModels([]);
  const state = store.getState();
  assert.equal(state.pendingSelection, null);
  assert.deepEqual(state.configuration.settings.modelIds, ['a']);
  assert.equal(state.selectionError.message, 'No access');
  assert.ok(state.results, 'results stay visible');
  store.stop();
});

test('saving model inputs keeps a selection made while the form was open', async () => {
  const { store, server, start } = setup();
  await start();
  await Promise.all([store.selectModels(['b']), store.saveSettings(current => ({ ...current, seasonStart: '2026-12-01' }))]);
  assert.deepEqual(server.settings, { modelIds: ['b'], seasonStart: '2026-12-01', models: {} });
  store.stop();
});

test('leaving the station right after a click still saves the selection', async () => {
  const { store, server, start } = setup();
  await start();
  const save = store.selectModels([]);
  store.stop(); store.cancelConfiguration();
  await save;
  assert.deepEqual(server.settings.modelIds, []);
});

test('results stay visible while refreshing and after a failure, then recover by themselves', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const { store, server, calls, start } = setup();
  await start();
  const first = store.getState().results;
  server.failResults = new TypeError('Failed to fetch');
  t.mock.timers.tick(60_200);
  assert.equal(store.getState().loading, true);
  assert.equal(store.getState().results, first);
  await flush();
  assert.equal(store.getState().results, first);
  assert.equal(store.getState().willRetry, true);
  t.mock.timers.tick(10_000); await flush();
  assert.equal(calls.results.length, 3);
  t.mock.timers.tick(10_000); await flush();
  assert.equal(calls.results.length, 3, 'the second retry waits longer');
  server.failResults = null;
  t.mock.timers.tick(10_000); await flush();
  assert.equal(store.getState().error, null);
  assert.notEqual(store.getState().results, first);
  store.stop();
});

test('permanent errors are not retried and lost access clears the results', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  for (const [status, cleared] of [[404, false], [403, true], [401, true]]) {
    const { store, server, calls, start } = setup();
    await start();
    server.failResults = new BenchmarkApiError(status, 'Failed', null);
    t.mock.timers.tick(60_200); await flush();
    t.mock.timers.tick(3_600_000); await flush();
    assert.equal(calls.results.length, 2, `HTTP ${status}`);
    assert.equal(store.getState().results === null, cleared, `HTTP ${status}`);
    assert.equal(calls.unauthorized, status === 401 ? 1 : 0);
    store.stop();
  }
});

test('changing the window ignores the late response for the previous one', async () => {
  const { store, calls, start } = setup();
  await start();
  store.stop(); store.start({ days: 7, historyDays: 90 });
  store.stop(); store.start({ days: 15, historyDays: 60 });
  await flush();
  assert.equal(calls.results[1].signal.aborted, true);
  assert.equal(store.getState().results.historyDays, 60);
  assert.ok(calls.results.every(options => options.includeSeries));
  store.stop();
});
