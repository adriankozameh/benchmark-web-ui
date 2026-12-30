import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isPowderyMildewShown, powderyMildewDates, powderyMildewDays, powderyMildewLevel, powderyMildewPeak } from '../src/components/powderyMildew.ts';

test('powdery mildew follows the station selection until a choice is made on this browser', () => {
  assert.equal(isPowderyMildewShown(null, null), true);
  assert.equal(isPowderyMildewShown(null, []), false);
  assert.equal(isPowderyMildewShown(null, ['almond_alternaria_dsv']), false);
  assert.equal(isPowderyMildewShown(true, []), true);
  assert.equal(isPowderyMildewShown(false, null), false);
});

test('levels follow the UC Davis bands and reject other scales', () => {
  assert.deepEqual([0, 30, 30.1, 40, 50, 59.9, 60, 100].map(powderyMildewLevel),
    ['low', 'low', 'moderate', 'moderate', 'moderate', 'moderate', 'high', 'high']);
  assert.deepEqual([-1, 101, NaN].map(powderyMildewLevel), [null, null, null]);
});

test('daily values keep unknown days empty and ignore the old hourly index', () => {
  const day = (localDate, value) => ({ localDate, utcDateTime: `${localDate}T08:00:00Z`, values: value === undefined ? {} : { POWDERY_MILDEW: value } });
  const data = { forecast: { from: '2026-12-28T08:00:00Z', to: '2027-01-01T08:00:00Z', timeZone: 'America/Los_Angeles' },
    products: { daily: [day('2026-12-28', 40), day('2026-12-29', 60), day('2026-12-30', 60), day('2026-12-31')],
      hourly: [{ utcDateTime: '2026-12-31T20:00:00Z', values: { POWDERY_MILDEW: 100 } }] } };
  const days = powderyMildewDays(data, powderyMildewDates(data));
  assert.deepEqual(days.map(({ value, level }) => [value, level]), [[40, 'moderate'], [60, 'high'], [60, 'high'], [null, null]]);
  assert.deepEqual(powderyMildewPeak(days), { date: '2026-12-29', value: 60 });
  assert.equal(powderyMildewPeak([]), null);
});
