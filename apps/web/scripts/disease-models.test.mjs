import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildDiseaseSettings, CITRUS_MODEL, diseaseDate, diseaseDateLimits, diseaseDraft, diseaseMetrics,
  diseasePlotPoints, diseaseQueryKey, diseaseSampleValue, diseaseStatusLabel, diseaseThreshold, DISEASE_METRICS,
  DISEASE_NAMES, DISEASE_NOTICES, normalizeSelection, primaryDiseaseMetric, visibleDiseaseEvents } from '../src/components/diseaseModels.ts';
import { zonedMidnight } from '../src/components/forecastDaily.ts';
import { errorMessage, t } from '../src/language.ts';

const ZONE = 'America/Los_Angeles';
const today = '2026-12-28';
const catalog = Object.keys(DISEASE_NAMES).map(id => ({ id, name: DISEASE_NAMES[id], crops: [], target: '',
  timestep: id === 'spinach_downy_mildew' ? 'hourly' : 'daily', decisionType: '', sourceProvenance: '',
  defaultThreshold: id === CITRUS_MODEL ? 100 : id.includes('alternaria_dsv') ? 10 : null, references: [], notes: '' }));
const base = () => ({ modelIds: null, seasonStart: null, wetnessRhThreshold: 90, wetnessRainThresholdMm: .2,
  models: { [CITRUS_MODEL]: { lastSprayAt: '2026-11-01T09:30:00Z', infestation: 'moderate', futureOption: 'keep' },
    almond_alternaria_dsv: { threshold: 12, siteCalibration: true } }, futureSetting: { keep: true } });
const midnight = (date, zone) => new Date(zonedMidnight(date, zone)).toISOString();
const sample = (time, values, forecast = false, state = 'COMPLETE') => ({ time, localDate: time.slice(0, 10), values, forecast, state });
const result = (id = 'almond_alternaria_dsv') => ({ model: catalog.find(m => m.id === id), status: 'READY',
  summary: { threshold: 10 }, latestObserved: null, latestForecast: null, series: [], events: [], notices: [] });

test('the five backend model IDs have readable names and usable primary metrics', () => {
  assert.equal(catalog.length, 5);
  for (const model of catalog) assert.ok(primaryDiseaseMetric(result(model.id)));
  assert.equal(primaryDiseaseMetric(result('lettuce_downy_mildew')), 'infection');
  assert.equal(primaryDiseaseMetric(result('spinach_downy_mildew')), 'progress_light_pct');
});

test('missing or incomplete samples never become zero-risk readings', () => {
  assert.equal(diseaseSampleValue(null, 'infection'), null);
  assert.equal(diseaseSampleValue(sample('2026-12-28', {}, false), 'infection'), null);
  assert.equal(diseaseSampleValue(sample('2026-12-28', { infection: 0 }, false, 'INCOMPLETE_WEATHER'), 'infection'), null);
  assert.equal(diseaseSampleValue(sample('2026-12-28', { infection: 0 }), 'infection'), 0);
  assert.equal(diseaseSampleValue(sample('2026-12-28', { infection: NaN }), 'infection'), null);
});

test('estimated results remain usable and retain their quality label without concealing incomplete results', () => {
  const model = result();
  assert.equal(diseaseStatusLabel(model), 'Data ready');
  model.dataQuality = { minimumDailyCoveragePercent: 80, estimatedHours: 4 };
  assert.equal(diseaseStatusLabel(model), 'Data ready · estimated');
  model.series = [sample('2026-12-28T08:00:00Z', { accumulated: 12 })];
  assert.equal(diseaseSampleValue(model.series[0], 'accumulated'), 12);
  assert.equal(diseasePlotPoints(model, DISEASE_METRICS[model.model.id][0], 'METRIC', 'O', 'F', 0, Infinity).length, 1);
  model.status = 'PARTIAL';
  assert.equal(diseaseStatusLabel(model), 'Incomplete data');
  model.status = 'NEEDS_CONFIGURATION';
  assert.equal(diseaseStatusLabel(model), 'Setup required');
  assert.notEqual(t('Data ready · estimated', 'es'), 'Data ready · estimated');
});

test('thresholds prefer the evaluated station settings over catalog defaults', () => {
  const model = result(CITRUS_MODEL);
  model.summary.threshold = 50;
  assert.equal(diseaseThreshold(model), 50);
  model.summary.threshold = NaN;
  assert.equal(diseaseThreshold(model), 100);
});

test('plot points retain source, preserve gaps, and never fabricate cumulative baselines', () => {
  const model = result();
  model.series = [sample('2026-12-23T08:00:00Z', { accumulated: 4 }),
    sample('2026-12-24T08:00:00Z', {}, false, 'INCOMPLETE_WEATHER'),
    sample('2026-12-25T08:00:00Z', { dsv: 2 }, true, 'INCOMPLETE_BASELINE'),
    sample('2026-12-26T08:00:00Z', { accumulated: 14 }, true),
    sample('2026-12-27T08:00:00Z', { accumulated: 0 }, true, 'BEFORE_BASELINE')];
  const cumulative = diseasePlotPoints(model, DISEASE_METRICS[model.model.id][0], 'METRIC', 'Observed', 'Forecast', 0, Infinity);
  assert.deepEqual(cumulative.map(p => [p.utcDateTime, p.provider, p.values.DISEASE_VALUE]), [
    ['2026-12-23T08:00:00Z', 'Observed', 4], ['2026-12-26T08:00:00Z', 'Forecast', 14]]);
  const daily = diseasePlotPoints(model, DISEASE_METRICS[model.model.id][1], 'METRIC', 'Observed', 'Forecast', 0, Infinity);
  assert.equal(daily[0].values.DISEASE_VALUE, 2);
  assert.equal(diseaseMetrics(model).some(m => m.key === 'dsv'), true);
});

test('temperature conversion is applied once while DSV and progress remain dimensionless', () => {
  const model = result();
  model.series = [sample('2026-12-28T08:00:00Z', { wet_mean_t: 20, accumulated: 12 })];
  const metric = DISEASE_METRICS[model.model.id].find(m => m.key === 'wet_mean_t');
  assert.equal(diseasePlotPoints(model, metric, 'IMPERIAL', 'O', 'F', 0, Infinity)[0].values.TEMPERATURE, 68);
  assert.equal(diseasePlotPoints(model, metric, 'METRIC', 'O', 'F', 0, Infinity)[0].values.TEMPERATURE, 20);
  assert.equal(diseasePlotPoints(model, DISEASE_METRICS[model.model.id][0], 'IMPERIAL', 'O', 'F', 0, Infinity)[0].values.DISEASE_VALUE, 12);
});

test('a shorter display window clips plots without recomputing accumulated model values', () => {
  const model = result();
  model.series = [sample('2026-10-01T07:00:00Z', { accumulated: 4 }), sample('2026-12-28T08:00:00Z', { accumulated: 19 })];
  const points = diseasePlotPoints(model, DISEASE_METRICS[model.model.id][0], 'METRIC', 'O', 'F', Date.parse('2026-12-01'), Date.parse('2027-01-01'));
  assert.equal(points.length, 1);
  assert.equal(points[0].values.DISEASE_VALUE, 19);
});

test('events show forecast conditions first and retain ongoing periods that start before the view', () => {
  const event = (time, forecast, extra = {}) => ({ time, forecast, kind: 'infection', severity: 'light', value: 1,
    start: time, end: time, message: '', ...extra });
  const events = [event('2026-12-01T00:00:00Z', false), event('2026-12-30T00:00:00Z', true),
    event('2026-12-29T00:00:00Z', true), event('2026-12-27T00:00:00Z', false),
    event('2026-12-26T00:00:00Z', false),
    event('2026-11-01T00:00:00Z', true, { end: '2026-12-29T00:00:00Z' })];
  const visible = visibleDiseaseEvents(events, Date.parse('2026-12-20'), Date.parse('2027-01-01'));
  assert.deepEqual(visible.map(e => e.time.slice(0, 10)), ['2026-11-01', '2026-12-29', '2026-12-30', '2026-12-27', '2026-12-26']);
});

test('query identities distinguish organizations, stations, station revisions and time windows', () => {
  assert.equal(new Set([diseaseQueryKey('a', 'x', '1', 7, 30), diseaseQueryKey('b', 'x', '1', 7, 30),
    diseaseQueryKey('a', 'y', '1', 7, 30), diseaseQueryKey('a', 'x', '2', 7, 30),
    diseaseQueryKey('a', 'x', '1', 15, 30), diseaseQueryKey('a', 'x', '1', 7, 60)]).size, 6);
});

test('saving preserves automatic future-model selection and unrelated model options', () => {
  const original = base(), draft = diseaseDraft(original, catalog, 'METRIC', ZONE);
  draft.seasonStart = '2026-12-01';
  const saved = buildDiseaseSettings(draft, original, catalog, today, ZONE, midnight);
  assert.equal(saved.modelIds, null);
  assert.equal(saved.seasonStart, '2026-12-01');
  assert.equal(saved.models[CITRUS_MODEL].futureOption, 'keep');
  assert.equal(saved.models.almond_alternaria_dsv.siteCalibration, true);
  assert.deepEqual(saved.futureSetting, { keep: true });
  assert.equal(original.seasonStart, null, 'the input object was not mutated');
});

test('blank optional values restore defaults and the saved selection is kept', () => {
  const original = { ...base(), modelIds: ['lettuce_downy_mildew'] }, draft = diseaseDraft(original, catalog, 'METRIC', ZONE);
  draft.lastSprayDate = ''; draft.thresholds.almond_alternaria_dsv = '';
  const saved = buildDiseaseSettings(draft, original, catalog, today, ZONE, midnight);
  assert.deepEqual(saved.modelIds, ['lettuce_downy_mildew']);
  assert.equal(saved.models[CITRUS_MODEL].lastSprayAt, null);
  assert.equal(saved.models.almond_alternaria_dsv.threshold, null);
});

test('imperial rain settings retain an untouched canonical threshold exactly', () => {
  const original = base(), draft = diseaseDraft(original, catalog, 'IMPERIAL', ZONE);
  assert.notEqual(draft.rain, '0.2');
  assert.equal(buildDiseaseSettings(draft, original, catalog, today, ZONE, midnight).wetnessRainThresholdMm, .2);
  draft.rain = '0.01';
  assert.equal(buildDiseaseSettings(draft, original, catalog, today, ZONE, midnight).wetnessRainThresholdMm, .254);
});

test('unchanged spray timestamps retain their exact instant during the repeated DST hour', () => {
  const original = base(), draft = diseaseDraft(original, catalog, 'METRIC', ZONE);
  assert.equal(draft.lastSprayDate, '2026-11-01');
  assert.equal(buildDiseaseSettings(draft, original, catalog, today, ZONE, midnight).models[CITRUS_MODEL].lastSprayAt,
    '2026-11-01T09:30:00Z');
  draft.lastSprayDate = '2026-12-20';
  assert.equal(buildDiseaseSettings(draft, original, catalog, today, ZONE, midnight).models[CITRUS_MODEL].lastSprayAt,
    '2026-12-20T08:00:00.000Z');
});

test('date limits use the station calendar rather than the browser date', () => {
  assert.equal(diseaseDate('2026-12-28T01:00:00Z', ZONE), '2026-12-27');
  const limits = diseaseDateLimits('2026-12-27');
  assert.equal(limits.maxSpray, '2026-12-27');
  assert.equal(limits.maxSeason, '2027-01-11');
});

for (const [field, value] of [['humidity', ''], ['humidity', '0'], ['humidity', '101'], ['rain', '0'],
  ['rain', 'Infinity'], ['seasonStart', '2026-02-30'], ['lastSprayDate', '2026-12-29']]) {
  test(`invalid ${field}=${value} is rejected with a specific Spanish validation message`, () => {
    const original = base(), draft = diseaseDraft(original, catalog, 'METRIC', ZONE);
    draft[field] = value;
    assert.throws(() => buildDiseaseSettings(draft, original, catalog, today, ZONE, midnight), error => {
      const spanish = errorMessage(error, 'es');
      assert.notEqual(spanish, error.message);
      assert.ok(!spanish.startsWith('No se pudo completar'), 'validation should be translated specifically');
      return true;
    });
  });
}

test('thresholds are validated before any settings request', () => {
  const original = base(), draft = diseaseDraft(original, catalog, 'METRIC', ZONE);
  draft.thresholds.almond_alternaria_dsv = 'NaN';
  assert.throws(() => buildDiseaseSettings(draft, original, catalog, today, ZONE, midnight));
});

test('selections are saved in one canonical form', () => {
  const ids = catalog.map(model => model.id);
  assert.equal(normalizeSelection(null, catalog), null);
  assert.equal(normalizeSelection([...ids].reverse(), catalog), null, 'selecting every model keeps future models enabled');
  assert.deepEqual(normalizeSelection([], catalog), []);
  assert.deepEqual(normalizeSelection([ids[2], 'retired_model', ids[0], ids[0]], catalog), [ids[0], ids[2]]);
});

test('model names, metric labels and weather notices all have Spanish translations', () => {
  for (const text of [...Object.values(DISEASE_NAMES), ...Object.values(DISEASE_NOTICES),
    ...Object.values(DISEASE_METRICS).flat().map(metric => metric.label)]) assert.notEqual(t(text, 'es'), text, text);
});
