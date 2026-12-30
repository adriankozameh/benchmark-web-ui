import type { ForecastProductsResponse } from '@benchmark/domain';
import { addDays, localDate } from './forecastDaily.ts';

/** A forecast index, not a backend disease model: it has no catalog entry or observed values. */
export const POWDERY_MILDEW = 'POWDERY_MILDEW';

export const POWDERY_MILDEW_HINT = 'The daily index is unavailable for some dates. Missing values do not mean zero risk.';

const storageKey = (stationId: string) => `benchmark.powderyMildew.${stationId}`;

/** The disease settings API only stores catalog models, so this choice is kept in the browser. */
export function loadPowderyMildewChoice(stationId: string): boolean | null {
  try {
    const stored = window.localStorage.getItem(storageKey(stationId));
    return stored === null ? null : stored === 'true';
  } catch { return null; }
}

export function savePowderyMildewChoice(stationId: string, shown: boolean): void {
  try { window.localStorage.setItem(storageKey(stationId), String(shown)); } catch { /* Lasts for this visit only. */ }
}

/** Without a choice on this browser, the index follows the station: shown only when every model is. */
export function isPowderyMildewShown(choice: boolean | null, selection: string[] | null): boolean {
  return choice ?? selection === null;
}

export type PowderyMildewLevel = 'low' | 'moderate' | 'high';

export const POWDERY_MILDEW_HIGH = 60;
const LOW_MAX = 30;

/**
 * UC Davis (Gubler-Thomas) bands for grapes: 0-30 low, 40-50 moderate, 60-100 high.
 * Values in the gaps count as moderate. Null means the value is not on the 0-100 scale.
 * https://ipm.ucanr.edu/agriculture/grape/powdery-mildew/
 */
export function powderyMildewLevel(value: number): PowderyMildewLevel | null {
  if (!(value >= 0 && value <= 100)) return null;
  return value >= POWDERY_MILDEW_HIGH ? 'high' : value > LOW_MAX ? 'moderate' : 'low';
}

export type PowderyMildewDay = { date: string; value: number | null; level: PowderyMildewLevel | null; outsideWindow?: boolean };

/** Current backends provide daily MIN/MAX; accept the canonical daily key from newer servers too. */
export function powderyMildewValue(values: Record<string, number>): number | null {
  const value = values[POWDERY_MILDEW] ?? values[`${POWDERY_MILDEW}_MAX`];
  return value !== undefined && Number.isFinite(value) ? value : null;
}

/** Local dates covered by the forecast, used when no disease model supplies the timeline dates. */
export function powderyMildewDates({ forecast }: ForecastProductsResponse): string[] {
  const zone = forecast.timeZone || 'UTC', last = localDate(Date.parse(forecast.to) - 1, zone), dates: string[] = [];
  for (let date = localDate(Date.parse(forecast.from), zone); date <= last; date = addDays(date, 1)) dates.push(date);
  return dates;
}

/** The backend calculates one index per local day; a day it leaves out is unknown, not zero. */
export function powderyMildewDays(data: ForecastProductsResponse, dates: string[]): PowderyMildewDay[] {
  const forecastWindow = new Set(powderyMildewDates(data));
  const values = new Map(data.products.daily.map(day => [day.localDate, powderyMildewValue(day.values)]));
  return dates.map(date => {
    if (!forecastWindow.has(date)) return { date, value: null, level: null, outsideWindow: true };
    const value = values.get(date);
    return value !== undefined && value !== null ? { date, value, level: powderyMildewLevel(value) } : { date, value: null, level: null };
  });
}

/** First day with the highest known index. */
export function powderyMildewPeak(days: PowderyMildewDay[]): { date: string; value: number } | null {
  return days.reduce<{ date: string; value: number } | null>((peak, { date, value }) =>
    value !== null && (peak === null || value > peak.value) ? { date, value } : peak, null);
}
