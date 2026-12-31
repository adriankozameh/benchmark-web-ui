import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assessObservedDay, assessRisk, compareRisk, datesMissingWeather, diseaseHistoryStart, forecastDates, timelineDates } from '../src/components/diseaseRisk.ts';

const response = { generatedAt: '2026-12-28T18:00:00Z', to: '2027-01-01T08:00:00Z', timeZone: 'America/Los_Angeles' };
const DATES = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'];
const METRIC = { almond_alternaria_dsv: 'accumulated', lettuce_downy_mildew: 'infection', spinach_downy_mildew: 'progress_light_pct' };

const sample = (id, localDate, value, forecast = true, state = 'COMPLETE') =>
  ({ time: `${localDate}T08:00:00Z`, localDate, forecast, state, values: value === null ? {} : { [METRIC[id] ?? 'score']: value } });
const result = (id, values, extra = {}) => {
  const series = values.map((value, index) => sample(id, DATES[index], value));
  return { model: { id, defaultThreshold: id === 'almond_alternaria_dsv' ? 10 : null }, status: 'READY', summary: {},
    latestObserved: null, latestForecast: series.at(-1) ?? null, series, events: [], notices: [], ...extra };
};
const event = (time, forecast, kind = 'infection') => ({ kind, time, start: null, end: null, severity: 'light', value: 1, forecast, message: '' });

test('forecast days run from the evaluation day to the end of the window in station time', () => {
  assert.deepEqual(forecastDates(response), DATES);
});

test('the completed observation day is prepended without moving or relabeling forecast dates', () => {
  const data = { ...response, evaluationDate: '2026-12-26', observationCutoff: '2026-12-28T00:00:00Z' };
  assert.deepEqual(timelineDates(data), ['2026-12-26', ...DATES]);
  assert.deepEqual(forecastDates(data), DATES);
  assert.deepEqual(timelineDates(response), DATES);
  assert.deepEqual(timelineDates({ ...response, evaluationDate: DATES[0] }), DATES);
});

test('the historical chart window follows the observation reference date, including DST', () => {
  assert.equal(diseaseHistoryStart({ ...response, evaluationDate: '2026-12-26' }, 7), Date.parse('2026-12-20T08:00:00Z'));
  assert.equal(diseaseHistoryStart(response, 7), Date.parse('2026-12-21T08:00:00Z'));
  assert.equal(diseaseHistoryStart({ ...response, evaluationDate: '2026-11-07' }, 7), Date.parse('2026-11-01T07:00:00Z'));
});

test('the observed reference cell uses only observed data for its actual local date', () => {
  const id = 'almond_alternaria_dsv', item = result(id, [30, 30, 30, 30]);
  item.series.push(sample(id, '2026-12-26', 12, false), sample(id, '2026-12-26', 99, true));
  assert.deepEqual(assessObservedDay(item, '2026-12-26', response.timeZone),
    { date: '2026-12-26', value: 12, reached: true, missing: null });
  item.series = [sample(id, '2026-12-26', null, false, 'INCOMPLETE_WEATHER')];
  assert.deepEqual(assessObservedDay(item, '2026-12-26', response.timeZone),
    { date: '2026-12-26', value: null, reached: false, missing: 'weather' });
});

test('projected weather for elapsed hours remains a forecast, never a new observation', () => {
  const id = 'almond_alternaria_dsv', item = result(id, [12, 1, 1, 1]);
  item.series[0].time = '2026-12-28T10:00:00Z';
  const risk = assessRisk(item, response);
  assert.equal(risk.level, 'forecast');
  assert.equal(risk.nextDate, '2026-12-28');
  assert.equal(assessObservedDay(item, '2026-12-28', response.timeZone).value, null);
});

test('a mid-window peak is reported even when the last forecast day is below the threshold', () => {
  const risk = assessRisk(result('almond_alternaria_dsv', [4, 14, 6, 2]), response);
  assert.equal(risk.level, 'forecast');
  assert.equal(risk.nextDate, '2026-12-29');
  assert.deepEqual(risk.peak, { date: '2026-12-29', value: 14 });
});

test('lettuce and spinach reach risk without a backend threshold', () => {
  const lettuce = assessRisk(result('lettuce_downy_mildew', [0, 0, 1, 1]), response);
  assert.deepEqual([lettuce.level, lettuce.nextDate, lettuce.daysReached], ['forecast', '2026-12-30', 2]);
  assert.equal(assessRisk(result('spinach_downy_mildew', [10, 99.9, 40, 0]), response).level, 'clear');
  assert.equal(assessRisk(result('spinach_downy_mildew', [10, 100, 40, 0]), response).nextDate, '2026-12-29');
});

test('the station threshold overrides the catalog default', () => {
  assert.equal(assessRisk(result('almond_alternaria_dsv', [4, 14, 6, 2], { summary: { threshold: 20 } }), response).level, 'clear');
});

test('missing data is never reported as an all-clear', () => {
  assert.equal(assessRisk(result('almond_alternaria_dsv', [1, 2, 3, 4]), response).level, 'clear');
  assert.equal(assessRisk(result('almond_alternaria_dsv', [1, null, 3, 4]), response).level, 'incomplete');
  assert.equal(assessRisk(result('almond_alternaria_dsv', []), response).level, 'unknown');
  const baseline = result('almond_alternaria_dsv', []);
  baseline.series = DATES.map(date => sample('almond_alternaria_dsv', date, 50, true, 'INCOMPLETE_BASELINE'));
  assert.equal(assessRisk(baseline, response).level, 'unknown');
});

test('only a recent observation means risk now', () => {
  const id = 'almond_alternaria_dsv';
  assert.equal(assessRisk(result(id, [1, 1, 1, 1], { latestObserved: sample(id, '2026-12-27', 12, false) }), response).level, 'current');
  assert.equal(assessRisk(result(id, [1, 1, 1, 1], { latestObserved: sample(id, '2026-12-20', 12, false) }), response).level, 'clear');
});

test('an observed value today is current risk, not a forecast', () => {
  const id = 'almond_alternaria_dsv', item = result(id, [12, 1, 3, 1]);
  item.series[0].forecast = false; item.latestObserved = item.series[0];
  const risk = assessRisk(item, response);
  assert.deepEqual([risk.level, risk.nextDate, risk.peak], ['current', null, { date: '2026-12-30', value: 3 }]);
  assert.equal(risk.days[0].reached, true);
});

test('an old threshold crossing does not outlive a reset, but a recent infection does', () => {
  const id = 'almond_alternaria_dsv', latestObserved = sample(id, '2026-12-28', 0, false);
  const observed = kind => result(id, [0, 0, 0, 0], { latestObserved, events: [event('2026-12-28T08:00:00Z', false, kind)] });
  assert.equal(assessRisk(observed('threshold'), response).level, 'clear');
  assert.equal(assessRisk(observed('infection'), response).level, 'current');
});

test('a future model without a threshold relies on its events', () => {
  assert.equal(assessRisk(result('new_model', [1, 1, 1, 1]), response).level, 'unknown');
  const risk = assessRisk(result('new_model', [1, 1, 1, 1], { events: [event('2026-12-30T20:00:00Z', true, 'threshold')] }), response);
  assert.deepEqual([risk.level, risk.nextDate], ['forecast', '2026-12-30']);
});

test('cards sort by urgency, then by the earliest forecast risk', () => {
  const id = 'almond_alternaria_dsv';
  const risks = { clear: result(id, [1, 1, 1, 1]), late: result(id, [1, 1, 1, 11]), unknown: result(id, []), early: result(id, [1, 11, 1, 1]),
    now: result(id, [1, 1, 1, 1], { latestObserved: sample(id, '2026-12-28', 12, false) }) };
  const order = Object.entries(risks).map(([name, item]) => [name, assessRisk(item, response)]).sort((a, b) => compareRisk(a[1], b[1]));
  assert.deepEqual(order.map(([name]) => name), ['now', 'early', 'late', 'unknown', 'clear']);
});

test('empty days say what the model is missing', () => {
  const id = 'almond_alternaria_dsv', reasons = (model, states, extra = {}) => {
    const item = result(model, [], extra);
    item.series = DATES.map((date, index) => sample(model, date, null, true, states[index]));
    return assessRisk(item, response).days.map(day => day.missing);
  };
  assert.deepEqual(reasons(id, ['INCOMPLETE_WEATHER', 'INCOMPLETE_BASELINE', 'BEFORE_SEASON'], { summary: { window_days: 7 } }),
    ['weather', 'history', 'season', 'none']);
  const citrus = 'citrus_alternaria_alter_rater';
  assert.deepEqual(reasons(citrus, ['INCOMPLETE_WEATHER', 'INCOMPLETE_BASELINE', 'INCOMPLETE_BASELINE', 'INCOMPLETE_BASELINE'],
    { status: 'NEEDS_CONFIGURATION' }), ['setup', 'setup', 'setup', 'setup']);
  assert.deepEqual(reasons(citrus, ['BEFORE_BASELINE', 'INCOMPLETE_WEATHER', 'INCOMPLETE_BASELINE', 'INCOMPLETE_BASELINE']),
    ['spray', 'weather', 'baseline', 'baseline']);
  assert.deepEqual(assessRisk(result(id, [1, 2, 3, 4]), response).days.map(day => day.missing), [null, null, null, null]);
});

test('missing-weather dates cover the seven-day window without duplicates', () => {
  const item = result('spinach_downy_mildew', []);
  item.series = ['2026-12-10', '2026-12-27', '2026-12-28', '2026-12-28'].map(date =>
    sample(item.model.id, date, null, false, 'INCOMPLETE_WEATHER'));
  assert.deepEqual(datesMissingWeather(item, DATES[0]), ['2026-12-27', '2026-12-28']);
});
