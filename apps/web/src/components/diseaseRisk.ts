import type { DiseaseEvent, DiseaseModelResult, DiseaseSample, StationDiseaseResponse } from '@benchmark/domain';
import { CITRUS_MODEL, diseaseSampleValue, diseaseThreshold, primaryDiseaseMetric } from './diseaseModels.ts';
import { addDays, localDate, zonedMidnight } from './forecastDaily.ts';

const DAY_MS = 86_400_000;

/** `incomplete`: nothing reached, but some forecast days have no usable value, so it is not an all-clear. */
export type RiskLevel = 'current' | 'forecast' | 'unknown' | 'incomplete' | 'clear';

const RISK_ORDER: RiskLevel[] = ['current', 'forecast', 'unknown', 'incomplete', 'clear'];

/** Why a day has no value. */
export type MissingReason = 'setup' | 'history' | 'baseline' | 'weather' | 'season' | 'spray' | 'none';

export type RiskDay = { date: string; value: number | null; reached: boolean; missing: MissingReason | null };

export type DiseaseRisk = {
  level: RiskLevel;
  days: RiskDay[];
  /** Forecast values only; today's observations count towards `current` and `days`. */
  nextDate: string | null;
  peak: { date: string; value: number } | null;
  daysWithValue: number;
  daysReached: number;
};

function missingReason(result: DiseaseModelResult, samples: DiseaseSample[]): MissingReason {
  const states = new Set(samples.map(sample => sample.state));
  if (states.has('BEFORE_SEASON')) return 'season';
  if (states.has('BEFORE_BASELINE')) return 'spray';
  if (result.status === 'NEEDS_CONFIGURATION') return 'setup';
  if (states.has('INCOMPLETE_WEATHER')) return 'weather';
  if (!states.has('INCOMPLETE_BASELINE')) return 'none';
  return result.summary.window_days === 7 ? 'history' : result.model.id === CITRUS_MODEL ? 'baseline' : 'weather';
}

/** Recent and upcoming local dates whose missing hours block this model, oldest first. */
export function datesMissingWeather(result: DiseaseModelResult, today: string): string[] {
  const from = addDays(today, -6);
  return [...new Set(result.series.filter(sample => sample.state === 'INCOMPLETE_WEATHER' && sample.localDate >= from)
    .map(sample => sample.localDate))].sort();
}

/** Value at which the primary metric means risk. Lettuce is a 0/1 flag and spinach is a percentage. */
export function riskThreshold(result: DiseaseModelResult): number | null {
  if (result.model.id === 'lettuce_downy_mildew') return 1;
  if (result.model.id === 'spinach_downy_mildew') return 100;
  return diseaseThreshold(result);
}

/** Local dates from the evaluation day through the end of the forecast window. */
export function forecastDates(response: Pick<StationDiseaseResponse, 'generatedAt' | 'to' | 'timeZone'>): string[] {
  const last = localDate(Date.parse(response.to) - 1, response.timeZone);
  const dates: string[] = [];
  for (let date = localDate(Date.parse(response.generatedAt), response.timeZone); date <= last; date = addDays(date, 1)) dates.push(date);
  return dates;
}

/** Keep the completed observation day separate from the actual upcoming forecast dates. */
export function timelineDates(response: Pick<StationDiseaseResponse, 'generatedAt' | 'to' | 'timeZone' | 'evaluationDate'>): string[] {
  const dates = forecastDates(response);
  return response.evaluationDate && dates[0] && response.evaluationDate < dates[0]
    ? [response.evaluationDate, ...dates] : dates;
}

export function diseaseHistoryStart(response: Pick<StationDiseaseResponse, 'generatedAt' | 'timeZone' | 'evaluationDate'>,
  historyDays: number): number {
  const end = response.evaluationDate ? addDays(response.evaluationDate, 1) : localDate(Date.parse(response.generatedAt), response.timeZone);
  return zonedMidnight(addDays(end, -historyDays), response.timeZone);
}

/** A historical reference cell only includes observed samples and observed events. */
export function assessObservedDay(result: DiseaseModelResult, date: string, zone: string): RiskDay {
  const metric = primaryDiseaseMetric(result), threshold = riskThreshold(result);
  const samples = result.series.filter(sample => !sample.forecast && sample.localDate === date);
  const values = samples.map(sample => diseaseSampleValue(sample, metric)).filter((value): value is number => value !== null);
  const value = values.length > 0 ? Math.max(...values) : null;
  const reached = (value !== null && threshold !== null && value >= threshold)
    || result.events.some(event => !event.forecast && (event.kind === 'infection' || threshold === null)
      && localDate(Date.parse(event.time), zone) === date);
  return { date, value, reached, missing: value === null ? missingReason(result, samples) : null };
}

export function assessRisk(result: DiseaseModelResult,
  response: Pick<StationDiseaseResponse, 'generatedAt' | 'to' | 'timeZone'>): DiseaseRisk {
  const metric = primaryDiseaseMetric(result), threshold = riskThreshold(result);
  const now = Date.parse(response.generatedAt), dates = forecastDates(response), today = dates[0] ?? '';
  const reaches = (value: number | null) => value !== null && threshold !== null && value >= threshold;
  // Threshold events repeat what the samples say; only a model without a known threshold depends on them.
  const signalsRisk = (event: DiseaseEvent) => event.kind === 'infection' || threshold === null;

  const days = new Map<string, RiskDay>(dates.map(date => [date, { date, value: null, reached: false, missing: null }]));
  let nextDate: string | null = null, peak: DiseaseRisk['peak'] = null;
  const addForecastRisk = (date: string) => { if (nextDate === null || date < nextDate) nextDate = date; };
  const addSample = (sample: DiseaseSample) => {
    const day = days.get(sample.localDate), value = diseaseSampleValue(sample, metric);
    if (!day || value === null) return;
    day.value = day.value === null ? value : Math.max(day.value, value);
    day.reached ||= reaches(value);
    if (!sample.forecast) return;
    if (peak === null || value > peak.value) peak = { date: sample.localDate, value };
    if (reaches(value)) addForecastRisk(sample.localDate);
  };
  result.series.forEach(addSample);
  for (const event of result.events) {
    const day = signalsRisk(event) ? days.get(localDate(Date.parse(event.time), response.timeZone)) : undefined;
    if (!day) continue;
    day.reached = true;
    if (event.forecast) addForecastRisk(day.date);
  }

  const observed = result.latestObserved;
  // An old reading says nothing about today.
  const observedIsRecent = observed !== null && observed.localDate >= addDays(today, -1);
  const current = (observedIsRecent && reaches(diseaseSampleValue(observed, metric)))
    || result.series.some(sample => !sample.forecast && sample.localDate === today && reaches(diseaseSampleValue(sample, metric)))
    || result.events.some(event => !event.forecast && signalsRisk(event)
      && Date.parse(event.time) <= now && Date.parse(event.end ?? event.time) >= now - DAY_MS);

  for (const day of days.values()) {
    if (day.value === null) day.missing = missingReason(result, result.series.filter(sample => sample.localDate === day.date));
  }
  const list = [...days.values()], withValue = list.filter(day => day.value !== null);
  const level: RiskLevel = current ? 'current' : nextDate ? 'forecast'
    : withValue.length === 0 || threshold === null ? 'unknown'
      : withValue.length < list.length ? 'incomplete' : 'clear';
  return { level, days: list, nextDate, peak, daysWithValue: withValue.length, daysReached: list.filter(day => day.reached).length };
}

/** Most urgent first; forecast risks by date; otherwise the backend order is kept. */
export function compareRisk(a: DiseaseRisk, b: DiseaseRisk): number {
  return RISK_ORDER.indexOf(a.level) - RISK_ORDER.indexOf(b.level)
    || (a.level === 'forecast' ? a.nextDate!.localeCompare(b.nextDate!) : 0);
}
