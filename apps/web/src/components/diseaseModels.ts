import type { DiseaseEvent, DiseaseModelMetadata, DiseaseModelResult, DiseaseSample, DiseaseSettings,
  DisplayUnits, StationTimeSeriesPoint } from '@benchmark/domain';

export const CITRUS_MODEL = 'citrus_alternaria_alter_rater';

export const DISEASE_NAMES: Record<string, string> = {
  almond_alternaria_dsv: 'Almond Alternaria leaf spot',
  lettuce_downy_mildew: 'Lettuce downy mildew',
  pistachio_alternaria_dsv: 'Pistachio Alternaria late blight',
  citrus_alternaria_alter_rater: 'Citrus Alternaria brown spot',
  spinach_downy_mildew: 'Spinach downy mildew',
};

export type DiseaseMetric = { key: string; label: string; unit: 'DSV' | 'points' | 'h' | '%' | 'temperature' | '';
  complete: boolean };

const dsvMetrics: DiseaseMetric[] = [
  { key: 'accumulated', label: 'Seven-day disease severity', unit: 'DSV', complete: true },
  { key: 'dsv', label: 'Daily disease severity', unit: 'DSV', complete: false },
  { key: 'wet_hours', label: 'Leaf wetness duration', unit: 'h', complete: false },
  { key: 'wet_mean_t', label: 'Temperature during wet hours', unit: 'temperature', complete: false },
];

export const DISEASE_METRICS: Record<string, DiseaseMetric[]> = {
  almond_alternaria_dsv: dsvMetrics,
  pistachio_alternaria_dsv: dsvMetrics,
  lettuce_downy_mildew: [
    { key: 'wet_h_after_sunrise', label: 'Leaf wetness after sunrise', unit: 'h', complete: true },
    { key: 't_wet_mean', label: 'Temperature in the first three hours', unit: 'temperature', complete: true },
    { key: 't_post_mean', label: 'Temperature in the following four hours', unit: 'temperature', complete: true },
    { key: 'infection', label: 'Infection conditions (0 = not met, 1 = met)', unit: '', complete: true },
  ],
  citrus_alternaria_alter_rater: [
    { key: 'since_spray', label: 'Points since the season or spray baseline', unit: 'points', complete: true },
    { key: 'points', label: 'Daily ALTER-RATER points', unit: 'points', complete: false },
    ...[5, 7, 10, 14].map(days => ({ key: `sum_${days}d`, label: `${days}-day ALTER-RATER points`, unit: 'points' as const, complete: false })),
  ],
  spinach_downy_mildew: [
    { key: 'progress_light_pct', label: 'Light-infection progress', unit: '%', complete: true },
    { key: 'progress_moderate_pct', label: 'Moderate-infection progress', unit: '%', complete: true },
    { key: 'progress_severe_pct', label: 'Severe-infection progress', unit: '%', complete: true },
  ],
};

export const DISEASE_NOTICES: Record<string, string> = {
  LEAF_WETNESS_ESTIMATED_FROM_RH_AND_RAIN: 'Leaf wetness is estimated from humidity and rain.',
  MODELS_NOT_FIELD_VALIDATED: 'These weather-based models require local validation.',
  WEATHER_COVERAGE_INCOMPLETE: 'Some weather hours are missing. Missing values are not zero risk.',
  RECENT_HOURS_FROM_FORECAST: 'Recent hours use forecasts until their observations are saved.',
  NO_OBSERVATION_HISTORY: 'Observed weather history is unavailable.',
  NO_FORECAST_DATA: 'Forecast weather is unavailable.',
  NO_MODELS_ENABLED: 'No disease models are selected for this station.',
  INCOMPLETE_INPUT_OR_BASELINE: 'Some results are incomplete because weather or baseline information is missing.',
  WEATHER_GAPS_ESTIMATED: 'Missing weather hours were estimated from nearby readings within the same local day. Results include these estimates.',
  SUNRISE_ESTIMATED_FROM_DAY_LENGTH: 'Sunrise is estimated from day length because solar data is unavailable.',
  SET_SEASON_START_OR_RECORDED_SPRAY_FOR_CUMULATIVE_POINTS: 'Set a season start or recorded spray date to calculate citrus cumulative points.',
};

export function finiteDiseaseValue(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function diseaseStatusLabel(result: DiseaseModelResult): string {
  if (result.status === 'READY') return (result.dataQuality?.estimatedHours ?? 0) > 0 ? 'Data ready · estimated' : 'Data ready';
  return { PARTIAL: 'Incomplete data', NO_DATA: 'No usable result', NEEDS_CONFIGURATION: 'Setup required' }[result.status]
    ?? 'Result unavailable';
}

export function primaryDiseaseMetric(result: DiseaseModelResult): string {
  if (result.model.id === 'lettuce_downy_mildew') return 'infection';
  return DISEASE_METRICS[result.model.id]?.[0]?.key
    ?? Object.keys(result.latestForecast?.values ?? result.latestObserved?.values ?? {})[0] ?? '';
}

export function diseaseSampleValue(sample: DiseaseSample | null, metric: string): number | null {
  return sample?.state === 'COMPLETE' ? finiteDiseaseValue(sample.values[metric]) : null;
}

export function diseaseThreshold(result: DiseaseModelResult): number | null {
  return finiteDiseaseValue(result.summary.threshold) ?? finiteDiseaseValue(result.model.defaultThreshold);
}

export function diseaseQueryKey(org: string, station: string, version: string, days: number, historyDays: number): string {
  return JSON.stringify([org, station, version, days, historyDays]);
}

export function diseaseMetrics(result: DiseaseModelResult): DiseaseMetric[] {
  const keys = new Set(result.series.flatMap(sample => Object.keys(sample.values)));
  const known = DISEASE_METRICS[result.model.id];
  return known ? known.filter(metric => keys.has(metric.key)) : [...keys].filter(key => key !== 'threshold_reached')
    .map(key => ({ key, label: key.replaceAll('_', ' '), unit: '', complete: true }));
}

export function diseasePlotPoints(result: DiseaseModelResult, metric: DiseaseMetric, units: DisplayUnits,
  observedLabel: string, forecastLabel: string, from: number, to: number): Array<StationTimeSeriesPoint & { time: number }> {
  const chartKey = metric.unit === 'temperature' ? 'TEMPERATURE' : 'DISEASE_VALUE';
  return result.series.flatMap(sample => {
    const time = Date.parse(sample.time);
    const value = finiteDiseaseValue(sample.values[metric.key]);
    if (value === null || !Number.isFinite(time) || time < from || time >= to
      || sample.state === 'BEFORE_SEASON' || sample.state === 'BEFORE_BASELINE'
      || sample.state === 'INCOMPLETE_WEATHER' || (metric.complete && sample.state !== 'COMPLETE')) return [];
    const display = metric.unit === 'temperature' && units === 'IMPERIAL' ? value * 9 / 5 + 32 : value;
    return [{ utcDateTime: sample.time, localDateTime: null, time, hoursFrom0Time: null,
      provider: sample.forecast ? forecastLabel : observedLabel, values: { [chartKey]: display } }];
  }).sort((a, b) => a.time - b.time);
}

/** Forecast events first, then the most recent observed events. Keep ongoing periods in view. */
export function visibleDiseaseEvents(events: DiseaseEvent[], from: number, to: number): DiseaseEvent[] {
  return events.filter(event => {
    const time = Date.parse(event.time), start = Date.parse(event.start ?? event.time), end = Date.parse(event.end ?? event.time);
    return Number.isFinite(time) && time < to && (time >= from || (end >= from && start < to));
  }).sort((a, b) => Number(b.forecast) - Number(a.forecast)
    || (a.forecast ? Date.parse(a.time) - Date.parse(b.time) : Date.parse(b.time) - Date.parse(a.time)));
}

export function diseaseDate(instant: string, zone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(instant));
}

function shiftDate(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
}

export function diseaseDateLimits(today: string) {
  return { min: shiftDate(today, -366), maxSeason: shiftDate(today, 15), maxSpray: today };
}

/**
 * Canonical saved form of a selection: null means every model, including ones added later; [] means none.
 * IDs the catalog no longer offers are dropped, and the catalog order is kept.
 */
export function normalizeSelection(ids: string[] | null, catalog: DiseaseModelMetadata[]): string[] | null {
  if (ids === null) return null;
  const selected = new Set(ids), known = catalog.map(model => model.id).filter(id => selected.has(id));
  return catalog.length > 0 && known.length === catalog.length ? null : known;
}

export function isModelSelected(id: string, selection: string[] | null): boolean {
  return selection === null || selection.includes(id);
}

export type DiseaseDraft = {
  seasonStart: string; humidity: string;
  rain: string; rainUnits: DisplayUnits; thresholds: Record<string, string>;
  infestation: 'heavy' | 'moderate' | 'light'; lastSprayDate: string;
};

function rainText(mm: number, units: DisplayUnits): string {
  return String(Number((units === 'IMPERIAL' ? mm / 25.4 : mm).toPrecision(8)));
}

export function diseaseDraft(settings: DiseaseSettings, models: DiseaseModelMetadata[], units: DisplayUnits, zone: string): DiseaseDraft {
  const citrus = settings.models[CITRUS_MODEL];
  return { seasonStart: settings.seasonStart ?? '', humidity: String(settings.wetnessRhThreshold),
    rain: rainText(settings.wetnessRainThresholdMm, units), rainUnits: units,
    thresholds: Object.fromEntries(models.filter(model => model.defaultThreshold !== null)
      .map(model => [model.id, settings.models[model.id]?.threshold == null ? '' : String(settings.models[model.id].threshold)])),
    infestation: citrus?.infestation ?? 'moderate', lastSprayDate: citrus?.lastSprayAt ? diseaseDate(citrus.lastSprayAt, zone) : '' };
}

function validDate(value: string): boolean {
  const time = Date.parse(`${value}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

/** Preserve other model options, the saved model selection and unchanged spray instants. */
export function buildDiseaseSettings(draft: DiseaseDraft, base: DiseaseSettings, catalog: DiseaseModelMetadata[],
  today: string, zone: string, midnight: (date: string, zone: string) => string): DiseaseSettings {
  const limits = diseaseDateLimits(today);
  if (draft.seasonStart && (!validDate(draft.seasonStart) || draft.seasonStart < limits.min || draft.seasonStart > limits.maxSeason))
    throw new Error('Choose a season start within the past 366 days or next 15 days.');
  if (draft.lastSprayDate && (!validDate(draft.lastSprayDate) || draft.lastSprayDate < limits.min || draft.lastSprayDate > today))
    throw new Error('Choose an actual spray date within the past 366 days.');
  const humidity = Number(draft.humidity), rain = Number(draft.rain);
  if (!draft.humidity.trim() || !Number.isFinite(humidity) || humidity <= 0 || humidity > 100)
    throw new Error('Enter a humidity threshold greater than 0 and at most 100.');
  // A unit conversion must not subtly change an untouched scientific threshold.
  const rainMm = draft.rain === rainText(base.wetnessRainThresholdMm, draft.rainUnits)
    ? base.wetnessRainThresholdMm : draft.rainUnits === 'IMPERIAL' ? rain * 25.4 : rain;
  if (!draft.rain.trim() || !Number.isFinite(rainMm) || rainMm <= 0 || rainMm > 100)
    throw new Error('Enter a rain threshold greater than 0 and at most 100 mm (3.937 inches).');
  const known = new Set(catalog.map(model => model.id));
  const options = Object.fromEntries(Object.entries(base.models).map(([id, option]) => [id, { ...option }]));
  for (const model of catalog) {
    if (model.defaultThreshold === null) continue;
    const text = (draft.thresholds[model.id] ?? '').trim();
    const threshold = text ? Number(text) : null;
    if (threshold !== null && (!Number.isFinite(threshold) || threshold <= 0 || threshold > 10000))
      throw new Error('Enter a model threshold greater than 0 and at most 10000.');
    options[model.id] = { ...options[model.id], threshold };
  }
  if (known.has(CITRUS_MODEL)) {
    const previous = base.models[CITRUS_MODEL]?.lastSprayAt;
    const lastSprayAt = !draft.lastSprayDate ? null
      : previous && diseaseDate(previous, zone) === draft.lastSprayDate ? previous : midnight(draft.lastSprayDate, zone);
    options[CITRUS_MODEL] = { ...options[CITRUS_MODEL], infestation: draft.infestation, lastSprayAt };
  }
  return { ...base, seasonStart: draft.seasonStart || null,
    wetnessRhThreshold: humidity, wetnessRainThresholdMm: rainMm, models: options };
}
