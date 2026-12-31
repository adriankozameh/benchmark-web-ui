import { CurrentConditionsBar } from './CurrentConditionsBar';
import { ChartInfo } from './ChartInfo';
import { GladiatorControls } from './GladiatorControls';
import { GladiatorMetricSummary } from './GladiatorMetricSummary';
import { GladiatorProviderLegend } from './GladiatorProviderLegend';
import { chartProviders, highlightedProvider, GLADIATOR_DEFAULT_HORIZON, GLADIATOR_DEFAULT_WINDOW,
  readGladiatorPanelVisibility, saveGladiatorPanelVisibility, type GladiatorDisplay } from './gladiator';
import { forecastBarSlots, isPlottableForecastValue, usesForecastBars } from './forecastBars';
import { useGladiator } from './useGladiator';
import { providerLabel } from './forecastProviders';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { PointerEvent, ReactNode } from 'react';
import { CircleAlert, LoaderCircle, RefreshCw } from 'lucide-react';
import { BenchmarkApi, BenchmarkApiError } from '@benchmark/api';
import type { DisplayUnits, GladiatorHorizon, GladiatorWindow, StationTimeSeriesPoint, UserLanguage, WeatherStation } from '@benchmark/domain';
import { displayMetricValue, metricUnit } from '../forecastUnits';
import { errorMessage, locale, t } from '../language';
import { drawKey } from './motion/drawKey';
import { createChartTimeFormatter } from '../chartTime';
import { StationPicker, useSiteStations, type SiteFilterProps } from './StationPicker';
import { StationMap } from './StationMap';
import { aggregateDaily, dailyRule, dailyWindow, type DailyRule, type DayCoverage } from './forecastDaily';

// `days` is the daily view's span; ranges without it are hourly only.
const RANGES = [
  { label: '24 hours', hours: 24, days: null },
  { label: '3 days', hours: 72, days: 3 },
  { label: '7 days', hours: 168, days: 7 },
  { label: '15 days', hours: 375, days: 15 },
] as const;

type Aggregation = 'hourly' | 'daily';
type CompletedRequest = { key: string; api: BenchmarkApi };

const DAILY_TITLES: Record<DailyRule, string> = {
  range: 'Daily range', max: 'Daily maximum', sum: 'Daily total', mean: 'Daily average', atMax: 'Daily maximum',
};

const HOUR_MS = 60 * 60 * 1000;

const COLORS = ['#e44d47', '#2479ab', '#8061bd', '#319978', '#db9031', '#637897', '#a54683', '#6e8335', '#583000', '#e8c0d8', '#004030', '#20d8f8'];
const FIRST_METRICS = [
  'TEMPERATURE', 'RELATIVE_HUMIDITY', 'PRECIPITATION_QUANTITY',
  'PRECIPITATION_CHANCE', 'WIND_SPEED', 'WIND_GUST', 'WIND_DIRECTION',
  'CLOUD_COVER', 'PRESSURE', 'SOLAR_RADIATION', 'UV_INDEX',
];

const METRIC_LABELS: Record<string, string> = {
  ATMOSPHERIC_DISPERSION_INDEX: 'Atmospheric dispersion index',
  CLOUD_COVER: 'Cloud cover',
  EVAPOTRANSPIRATION: 'Evapotranspiration',
  HAINES_INDEX: 'Haines index',
  MIXING_HEIGHT: 'Mixing height',
  PRECIPITATION_CHANCE: 'Precipitation chance',
  PRECIPITATION_QUANTITY: 'Precipitation',
  PRECIPITATION_QUANTITY_PROBOFABOVE: 'Precipitation probability above',
  PRECIPITATION_QUANTITY_PROBOFBELOW: 'Precipitation probability below',
  PRESSURE: 'Pressure',
  RELATIVE_HUMIDITY: 'Relative humidity',
  SOLAR_RADIATION: 'Solar radiation',
  TEMPERATURE: 'Temperature',
  TEMPERATURE_PROBOFABOVE: 'Temperature probability above',
  TEMPERATURE_PROBOFBELOW: 'Temperature probability below',
  TRANSPORT_WIND_DIRECTION: 'Transport wind direction',
  TRANSPORT_WIND_SPEED: 'Transport wind speed',
  UV_INDEX: 'UV index',
  VENTILATION_RATE: 'Ventilation rate',
  WIND_DIRECTION: 'Wind direction',
  WIND_GUST: 'Wind gust',
  WIND_SPEED: 'Wind speed',
};

const WIND_DIRECTIONS: Record<string, string> = {
  WIND_SPEED: 'WIND_DIRECTION',
  TRANSPORT_WIND_SPEED: 'TRANSPORT_WIND_DIRECTION',
};

/** `coverage` marks daily points aggregated from an incomplete day (see forecastDaily). */
export type ChartPoint = StationTimeSeriesPoint & { time: number; coverage?: Record<string, DayCoverage> };

function metricLabel(metric: string, language: UserLanguage): string {
  return t(METRIC_LABELS[metric] ?? metric.replaceAll('_', ' ').toLowerCase(), language);
}

function formatValue(value: number, language: UserLanguage): string {
  return new Intl.NumberFormat(locale(language), { maximumFractionDigits: 2 }).format(value);
}

function formatMetricValue(metric: string, value: number, units: DisplayUnits, language: UserLanguage): string {
  if (units === 'IMPERIAL' && (metric === 'PRECIPITATION_QUANTITY' || metric === 'EVAPOTRANSPIRATION')) {
    return new Intl.NumberFormat(locale(language), { maximumFractionDigits: 3 }).format(value);
  }
  return formatValue(value, language);
}

export function ForecastDashboard({
  api, organizationId, stations, onUnauthorized, units, language, focusStationId, onStationChange,
  sites, siteId, onSiteChange,
}: SiteFilterProps & {
  api: BenchmarkApi;
  organizationId: string;
  stations: WeatherStation[];
  units: DisplayUnits;
  language: UserLanguage;
  onUnauthorized: () => void;
  focusStationId: string | null;
  onStationChange: (stationId: string) => void;
}) {
  const stationId = focusStationId ?? stations[0]?.id ?? '';
  const [rangeHours, setRangeHours] = useState<number>(72);
  const [aggregation, setAggregation] = useState<Aggregation>('hourly');
  const [windowStart, setWindowStart] = useState(() => Math.floor(Date.now() / HOUR_MS) * HOUR_MS);
  const [windowEnd, setWindowEnd] = useState(() => Math.floor(Date.now() / HOUR_MS) * HOUR_MS + 72 * HOUR_MS);
  const [refreshKey, setRefreshKey] = useState(0);
  const [locationPollAttempts, setLocationPollAttempts] = useState(0);
  const [points, setPoints] = useState<ChartPoint[]>([]);
  const [forecastTimeZone, setForecastTimeZone] = useState<{ stationId: string; value: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [completedForecast, setCompletedForecast] = useState<CompletedRequest | null>(null);
  const [completedConditions, setCompletedConditions] = useState<CompletedRequest | null>(null);
  const languageRef = useRef(language);
  languageRef.current = language;
  const [hiddenProviders, setHiddenProviders] = useState<string[]>([]);
  const [gladiatorDays, setGladiatorDays] = useState<GladiatorWindow>(GLADIATOR_DEFAULT_WINDOW);
  const [gladiatorHorizon, setGladiatorHorizon] = useState<GladiatorHorizon>(GLADIATOR_DEFAULT_HORIZON);
  const [gladiatorDisplay, setGladiatorDisplay] = useState<GladiatorDisplay>('all');
  const [gladiatorVisible, setGladiatorVisible] = useState(readGladiatorPanelVisibility);
  const gladiatorPanelId = useId();
  const activeGladiatorHorizon = gladiatorVisible ? gladiatorHorizon : GLADIATOR_DEFAULT_HORIZON;
  const activeGladiatorDays = gladiatorVisible ? gladiatorDays : GLADIATOR_DEFAULT_WINDOW;
  function selectGladiatorDisplay(mode: GladiatorDisplay) {
    setGladiatorDisplay(mode);
    setHiddenProviders([]);
  }
  function toggleGladiator() {
    const visible = !gladiatorVisible;
    if (!visible) {
      setGladiatorHorizon(GLADIATOR_DEFAULT_HORIZON);
      setGladiatorDays(GLADIATOR_DEFAULT_WINDOW);
    }
    setGladiatorVisible(visible);
    saveGladiatorPanelVisibility(visible);
  }

  const selectedStationId = stations.some((station) => station.id === stationId)
    ? stationId : stations[0]?.id ?? '';
  const selectedStation = stations.find((station) => station.id === selectedStationId);
  const siteStations = useSiteStations(stations, siteId, selectedStationId);
  const stationTimeZone = selectedStation?.timeZone ?? 'UTC';
  const dailyDays = RANGES.find((range) => range.hours === rangeHours)?.days ?? null;
  const effectiveAggregation: Aggregation = dailyDays ? aggregation : 'hourly';
  const displayUnits = units;
  const timeZone = forecastTimeZone?.stationId === selectedStationId
    ? forecastTimeZone.value : stationTimeZone;
  const forecastRequestKey = JSON.stringify([organizationId, selectedStationId, selectedStation?.locationRevision,
    stationTimeZone, rangeHours, effectiveAggregation, dailyDays, refreshKey]);
  const conditionsRequestKey = JSON.stringify([organizationId, selectedStationId,
    selectedStation?.locationRevision, selectedStation?.updatedAt]);
  const onConditionsLoadingChange = useCallback((pending: boolean) => {
    setCompletedConditions(pending ? null : { key: conditionsRequestKey, api });
  }, [api, conditionsRequestKey]);
  const primaryDataReady = !loading && !error && completedForecast?.key === forecastRequestKey
    && completedForecast.api === api && completedConditions?.key === conditionsRequestKey
    && completedConditions.api === api;

  useEffect(() => {
    if (!selectedStationId) return;
    let current = true;
    const controller = new AbortController();
    setLoading(true);
    setCompletedForecast(null);
    setError(null);
    setPoints([]);

    // Hourly: include the current forecast hour and exclude older valid times.
    // Daily: whole local days from tomorrow, so today's remaining hours never read as a full day.
    const now = Date.now();
    const window = effectiveAggregation === 'daily' && dailyDays
      ? dailyWindow(now, dailyDays, stationTimeZone)
      : { start: Math.floor(now / HOUR_MS) * HOUR_MS, end: Math.floor(now / HOUR_MS) * HOUR_MS + rangeHours * HOUR_MS };
    const from = new Date(window.start).toISOString();
    const to = new Date(window.end).toISOString();
    setWindowStart(window.start);
    setWindowEnd(window.end);
    void api.getStationForecast(organizationId, selectedStationId, from, to, controller.signal)
      .then((response) => {
        if (!current) return;
        setForecastTimeZone({ stationId: selectedStationId, value: response.timeZone || stationTimeZone });
        setPoints(response.points
          .map((point) => ({ ...point, time: Date.parse(point.utcDateTime) }))
          .filter((point) => Number.isFinite(point.time) && point.provider && point.values)
          .sort((a, b) => a.time - b.time));
      })
      .catch((cause: unknown) => {
        if (!current) return;
        if (cause instanceof BenchmarkApiError && cause.status === 401) {
          onUnauthorized();
          return;
        }
        setError(errorMessage(cause, languageRef.current));
      })
      .finally(() => {
        if (current) { setLoading(false); setCompletedForecast({ key: forecastRequestKey, api }); }
      });
    return () => { current = false; controller.abort(); };
  }, [api, organizationId, selectedStationId, selectedStation?.locationRevision,
      stationTimeZone, rangeHours, effectiveAggregation, dailyDays, refreshKey, onUnauthorized, forecastRequestKey]);

  useEffect(() => {
    // Keep the displayed range current when the dashboard stays open across an hour boundary.
    const timer = window.setTimeout(
      () => setRefreshKey((key) => key + 1),
      HOUR_MS - (Date.now() % HOUR_MS) + 1000,
    );
    return () => window.clearTimeout(timer);
  }, [windowStart]);

  useEffect(() => {
    setLocationPollAttempts(0);
  }, [selectedStationId, selectedStation?.locationRevision]);

  useEffect(() => {
    if (!selectedStation?.locationRevision || loading || points.length > 0) return;
    // The forecast API filters out the old coordinates. Poll until the scheduled provider
    // ingestion stores the first forecast for this station's current location.
    const delay = Math.min(30_000 * 2 ** locationPollAttempts, 300_000);
    const timer = window.setTimeout(() => {
      setLocationPollAttempts((attempts) => attempts + 1);
      setRefreshKey((key) => key + 1);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [selectedStation?.locationRevision, loading, points.length, locationPollAttempts]);

  const providers = useMemo(() => [...new Set(points.map((point) => point.provider))].sort(), [points]);
  const displayPoints = useMemo(() => points.map((point) => ({
    ...point,
    values: Object.fromEntries(Object.entries(point.values).map(([metric, value]) =>
      [metric, displayMetricValue(metric, value, displayUnits)])),
  })), [points, displayUnits]);
  // Trim to the window first: a point at its closing midnight would otherwise read as a one-hour day.
  const daily = useMemo(() => effectiveAggregation === 'daily'
    ? aggregateDaily(displayPoints.filter((point) => point.time >= windowStart && point.time < windowEnd), timeZone) : null,
    [effectiveAggregation, displayPoints, windowStart, windowEnd, timeZone]);
  const metrics = useMemo(() => {
    const available = [...new Set(points.flatMap((point) => Object.keys(point.values)))];
    // A direction is an angle: a line from 359° to 1° would misleadingly cross
    // the whole chart. Show it as arrows on its matching speed chart instead.
    return available.filter((metric) =>
      !((metric === 'WIND_DIRECTION' && available.includes('WIND_SPEED')) ||
        (metric === 'TRANSPORT_WIND_DIRECTION' && available.includes('TRANSPORT_WIND_SPEED'))))
      .sort((a, b) => {
      const ai = FIRST_METRICS.indexOf(a);
      const bi = FIRST_METRICS.indexOf(b);
      if (ai !== -1 || bi !== -1) return (ai === -1 ? Infinity : ai) - (bi === -1 ? Infinity : bi);
      return a.localeCompare(b);
      });
  }, [points]);
  const accuracyMetrics = useMemo(() => [...new Set(points.flatMap(point => Object.keys(point.values)))], [points]);
  const accuracy = useGladiator(api, organizationId, selectedStation, accuracyMetrics,
    activeGladiatorHorizon, activeGladiatorDays, refreshKey, onUnauthorized, primaryDataReady);
  const colors = Object.fromEntries(providers.map((provider, index) => [provider, COLORS[index % COLORS.length]]));

  if (!stations.length) {
    return <div className="forecast-empty">{t('Add a station in Settings to see its forecasts.', language)}</div>;
  }

  return (
    <div className="forecast-dashboard">
      {selectedStation && <CurrentConditionsBar key={`${organizationId}/${selectedStation.id}`} api={api} organizationId={organizationId} station={selectedStation} units={units} language={language} onUnauthorized={onUnauthorized} onLoadingChange={onConditionsLoadingChange} />}
      <div className="page-heading-row">
        <div>
          <span className="eyebrow">{t('Latest forecast', language)}</span>
          <h2>{t('Compare forecast providers', language)}</h2>
          <p>{t("Compare providers at the same moment. Times are shown in the selected station's local time zone.", language)}</p>
        </div>
        <button type="button" className="secondary-button" onClick={() => setRefreshKey((key) => key + 1)} disabled={loading}>
          <RefreshCw size={15} /> {t('Refresh', language)}
        </button>
      </div>

      <StationMap stations={siteStations.visibleStations} selectedStationId={selectedStationId}
        onSelect={onStationChange} language={language} />
      <div className="forecast-controls">
        <div className="forecast-filters">
          <StationPicker {...siteStations} sites={sites} stations={stations} stationId={selectedStationId}
            language={language} onSiteChange={onSiteChange} onStationChange={onStationChange} />
          <label className="field">
            <span>{t('Aggregation', language)}</span>
            <select value={effectiveAggregation} disabled={!dailyDays}
              title={dailyDays ? undefined : t('Daily view is available for 3, 7 and 15 days.', language)}
              onChange={(event) => setAggregation(event.target.value as Aggregation)}>
              <option value="hourly">{t('Hourly', language)}</option>
              <option value="daily">{t('Daily', language)}</option>
            </select>
          </label>
        </div>
        <div className="forecast-range" role="group" aria-label={t('Forecast time range', language)}>
          {RANGES.map((range) => (
            <button key={range.hours} type="button" className={rangeHours === range.hours ? 'selected' : ''}
              aria-pressed={rangeHours === range.hours} onClick={() => setRangeHours(range.hours)}>
              {t(range.label, language)}
            </button>
          ))}
        </div>
      </div>

      <div className="gladiator-visibility">
        <button type="button" className="secondary-button" aria-expanded={gladiatorVisible}
          aria-controls={gladiatorPanelId} onClick={toggleGladiator}>
          {t(gladiatorVisible ? 'Hide Gladiator Ring' : 'Show Gladiator Ring', language)}
        </button>
        {!gladiatorVisible && <span>{t('Best forecast: 24-hour lead time · past 7 completed days', language)}</span>}
      </div>
      <div id={gladiatorPanelId} hidden={!gladiatorVisible}>
        <GladiatorControls days={gladiatorDays} horizon={gladiatorHorizon} mode={gladiatorDisplay}
          language={language} onDays={setGladiatorDays} onHorizon={setGladiatorHorizon}
          onMode={selectGladiatorDisplay} />
      </div>

      {error && <div className="alert error"><CircleAlert size={18} /><div><strong>{t('Forecast unavailable', language)}</strong><span>{error}</span></div></div>}
      {loading && <div className="forecast-empty"><LoaderCircle className="spin" size={20} /> {t('Loading forecasts…', language)}</div>}
      {!loading && !error && points.length === 0 && (
        <div className="forecast-empty">{selectedStation?.locationRevision
          ? t('Forecasts for the new location are being prepared. Checking again automatically.', language)
          : t('No forecast data was returned for this station and time range.', language)}</div>
      )}

      {!loading && !error && daily && points.length > 0 && daily.max.length === 0 && (
        <div className="forecast-empty">{t('No complete forecast days are available for this range.', language)}</div>
      )}

      {!loading && !error && points.length > 0 && (!daily || daily.max.length > 0) && (
        <>
          <div className="forecast-provider-filter" role="group" aria-label={t('Visible forecast providers', language)}>
            <span>{t('Providers', language)}</span>
            {providers.map((provider) => (
              <button type="button" key={provider} aria-pressed={!hiddenProviders.includes(provider)}
                className={hiddenProviders.includes(provider) ? 'muted-provider' : ''}
                onClick={() => setHiddenProviders((hidden) => hidden.includes(provider)
                  ? hidden.filter((name) => name !== provider) : [...hidden, provider])}>
                <i style={{ background: colors[provider] }} />{providerLabel(provider)}
              </button>
            ))}
          </div>
          <div className="forecast-chart-grid">
            {metrics.map((metric) => {
              const rule = dailyRule(metric);
              const metricPoints = daily ? daily.max : displayPoints;
              const available = providers.filter(provider => metricPoints.some(point => point.provider === provider && isPlottableForecastValue(metric, point.values[metric])));
              const state = accuracy[metric as keyof typeof accuracy];
              const shown = chartProviders(available, hiddenProviders, gladiatorDisplay, state?.data);
              const preferred = highlightedProvider(state?.data, available, metric);
              return <MetricChart key={`${effectiveAggregation}-${metric}`} metric={metric}
                points={metricPoints}
                secondaryPoints={daily && rule === 'range' ? daily.min : undefined}
                title={daily ? `${metricLabel(metric, language)} · ${t(DAILY_TITLES[rule], language)}` : undefined}
                units={displayUnits} language={language}
                providers={shown} colors={colors} timeZone={timeZone}
                highlightedProvider={preferred && shown.includes(preferred) ? preferred : undefined}
                barCadenceMs={daily ? 24 * HOUR_MS : HOUR_MS}
                summary={<>
                  <GladiatorMetricSummary metric={metric} state={state} availableProviders={available}
                    mode={gladiatorDisplay} showAccuracy={false} units={displayUnits} language={language}
                    timeZone={timeZone} daily={effectiveAggregation === 'daily'} />
                  <GladiatorProviderLegend available={available} shown={shown} colors={colors} language={language} />
                </>}
                annotation={<>
                  <GladiatorMetricSummary metric={metric} state={state} availableProviders={available}
                    mode={gladiatorDisplay} showAccuracy units={displayUnits} language={language}
                    timeZone={timeZone} daily={effectiveAggregation === 'daily'} />
                  {metric === 'WIND_SPEED' && accuracyMetrics.includes('WIND_DIRECTION') &&
                    <div className="gladiator-direction"><h4>{t('Wind direction accuracy', language)}</h4>
                      <GladiatorMetricSummary metric="WIND_DIRECTION" state={accuracy.WIND_DIRECTION}
                        availableProviders={providers.filter(provider => points.some(point => point.provider === provider && Number.isFinite(point.values.WIND_DIRECTION)))}
                        mode="all" showAccuracy units={displayUnits} language={language} timeZone={timeZone} />
                    </div>}
                </>}
                windowStart={windowStart} windowEnd={windowEnd} />;
            })}
          </div>
          {metrics.length === 0 && <div className="forecast-empty">{t('No numeric metrics were returned.', language)}</div>}
        </>
      )}
    </div>
  );
}

const WIDTH = 760;
const HEIGHT = 236;
const LEFT = 57;
const RIGHT = 14;
const TOP = 16;
const BOTTOM = 47;

export function MetricChart({ metric, points, secondaryPoints, providers, colors, timeZone, windowStart, windowEnd, units, language, chartKind = 'forecast', title, maxGapMs, highlightedProvider, annotation, summary, reference, seriesBridge, barCadenceMs = HOUR_MS }: {
  metric: string;
  points: ChartPoint[];
  secondaryPoints?: ChartPoint[];
  units: DisplayUnits;
  language: UserLanguage;
  chartKind?: 'forecast' | 'observation';
  title?: string;
  maxGapMs?: number;
  highlightedProvider?: string;
  annotation?: ReactNode;
  summary?: ReactNode;
  reference?: { value: number; label: string };
  /** Decorative connection only; it is not a series or a source of hover values. */
  seriesBridge?: { from: string; to: string; color: string };
  barCadenceMs?: number;
  providers: string[];
  colors: Record<string, string>;
  timeZone: string;
  windowStart: number;
  windowEnd: number;
}) {
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const chartTitle = `${title ?? metricLabel(metric, language)}${metricUnit(metric, units) ? ` (${metricUnit(metric, units)})` : ''}`;
  const timeFormatter = useMemo(() => createChartTimeFormatter(timeZone, language), [timeZone, language]);
  const directionMetric = WIND_DIRECTIONS[metric];
  const bars = usesForecastBars(metric);
  const series = useMemo(() => providers.flatMap((provider) => {
    const matching = (source: ChartPoint[]) => source.filter((point) => point.provider === provider &&
      isPlottableForecastValue(metric, point.values[metric]));
    return [
      { provider, bound: 'max' as const, points: matching(points) },
      ...(secondaryPoints ? [{ provider, bound: 'min' as const, points: matching(secondaryPoints) }] : []),
    ];
  }), [points, secondaryPoints, providers, metric, bars]);
  const seriesKey = useMemo(() => drawKey(series.flatMap((item) => item.points.map((point) => point.values[metric]))), [series, metric]);
  const bridgeStart = seriesBridge && !bars
    ? series.find(item => item.provider === seriesBridge.from && item.bound === 'max')?.points.at(-1) : undefined;
  const bridgeEnd = seriesBridge && !bars
    ? series.find(item => item.provider === seriesBridge.to && item.bound === 'max')?.points[0] : undefined;
  const all = series.flatMap((item) => item.points);
  const hasPartial = all.some((point) => point.coverage?.[metric]);
  const times = [...new Set(all.map((point) => point.time))].sort((a, b) => a - b);
  const values = all.map((point) => point.values[metric]);
  if (reference && Number.isFinite(reference.value)) values.push(reference.value);
  const minTime = windowStart;
  const maxTime = windowEnd;
  const barSlots = bars ? forecastBarSlots(times, providers, minTime, maxTime, LEFT, WIDTH - RIGHT, barCadenceMs) : null;
  const low = values.length ? Math.min(...values) : 0;
  const high = values.length ? Math.max(...values) : 0;
  const padding = Math.max((high - low) * 0.08, Math.abs(high) * 0.01, 0.1);
  // Temperature readings and water balance can be negative; other metrics start at zero.
  const signed = ['TEMPERATURE', 'HEAT_INDEX', 'WIND_CHILL', 'WATER_BALANCE'].includes(metric);
  const min = signed ? low - padding : 0;
  const max = metric === 'PRECIPITATION_CHANCE' ? 100 : high + padding;
  const x = (time: number) => LEFT + (time - minTime) / (maxTime - minTime || 1) * (WIDTH - LEFT - RIGHT);
  const y = (value: number) => TOP + (max - value) / (max - min) * (HEIGHT - TOP - BOTTOM);
  const activeTime = hoverTime !== null && times.length > 0
    ? times.reduce((nearest, time) => Math.abs(time - hoverTime) < Math.abs(nearest - hoverTime) ? time : nearest)
    : null;
  const active = series.map((item) => ({
    provider: item.provider,
    bound: item.bound,
    point: item.points.find((point) => point.time === activeTime),
  })).filter((item) => item.point !== undefined);

  function move(event: PointerEvent<SVGSVGElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const position = Math.min(1, Math.max(0, (event.clientX - box.left - LEFT / WIDTH * box.width) /
      ((WIDTH - LEFT - RIGHT) / WIDTH * box.width)));
    setHoverTime(minTime + position * (maxTime - minTime));
  }

  return (
    <section className="forecast-chart-card" onPointerLeave={() => setHoverTime(null)} aria-label={`${title ?? metricLabel(metric, language)} ${t(chartKind === 'forecast' ? 'forecast chart' : 'observation chart', language)}${metricUnit(metric, units) ? ` ${t('in', language)} ${metricUnit(metric, units)}` : ''}`}>
      <div className="forecast-chart-heading"><h3 title={chartTitle}>{chartTitle}</h3>
        <div className="forecast-chart-actions"><span className="forecast-chart-zone" title={timeZone}>{timeFormatter.zone(windowStart)}</span>
          <ChartInfo title={chartTitle} language={language}>
            <p>{timeZone} · {timeFormatter.zone(windowStart)}</p>
            <p>{t('Move over the chart to compare values.', language)}</p>
            {all.length === 0 && <p>{t('Select a provider to view this metric.', language)}</p>}
            {bars && <p>{t('Bars compare providers side by side at each timestamp.', language)}</p>}
            {(secondaryPoints || hasPartial) && <div className="observation-range-legend">
              {secondaryPoints && <>
                <span><i />{t('Daily maximum', language)}</span>
                <span><i className="minimum" />{t('Daily minimum', language)}</span>
              </>}
              {hasPartial && <span><i className="partial" />{t('Partial day', language)}</span>}
            </div>}
            {directionMetric && <p>{t('Arrows point toward where the wind comes from · degrees clockwise from true north', language)}</p>}
            {hasPartial && <details><summary>{t('Partial day', language)}</summary>
              <ul>{series.filter(item => item.bound === 'max').flatMap(item => item.points
                .filter(point => point.coverage?.[metric]).map(point => <li key={`${item.provider}-${point.time}`}>
                  {providerLabel(item.provider)} · {timeFormatter.date(point.time)} · {t('Partial day ({hours} of {expected} hours)', language)
                    .replace('{hours}', String(point.coverage![metric].hours)).replace('{expected}', String(point.coverage![metric].expected))}
                </li>))}</ul>
            </details>}
            {annotation}
          </ChartInfo>
        </div>
      </div>
          <svg className="forecast-plot" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img"
            aria-label={`${title ?? metricLabel(metric, language)} ${t('by provider', language)}, ${timeFormatter.dateTime(minTime)} ${t('to', language)} ${timeFormatter.dateTime(maxTime)}${directionMetric ? `; ${t('arrows point toward the wind source', language)}` : ''}`}
            onPointerMove={move}>
            {[0, 0.5, 1].map((fraction) => {
              const rowY = TOP + fraction * (HEIGHT - TOP - BOTTOM);
              return <g key={fraction}>
                <line x1={LEFT} x2={WIDTH - RIGHT} y1={rowY} y2={rowY} stroke="#edf1f5" />
                {all.length > 0 && <text x={LEFT - 9} y={rowY + 4} textAnchor="end" className="forecast-axis">{formatMetricValue(metric, max - fraction * (max - min), units, language)}</text>}
              </g>;
            })}
            {[0, 0.25, 0.5, 0.75, 1].map((fraction) => {
              const tickX = LEFT + fraction * (WIDTH - LEFT - RIGHT);
              const timestamp = minTime + fraction * (maxTime - minTime);
              return <text key={fraction} x={tickX} y={HEIGHT - 22}
                textAnchor={fraction === 0 ? 'start' : fraction === 1 ? 'end' : 'middle'}
                className="forecast-axis">
                <tspan x={tickX}>{timeFormatter.date(timestamp)}</tspan>
                <tspan x={tickX} dy={15}>{timeFormatter.time(timestamp)}</tspan>
              </text>;
            })}
            {reference && Number.isFinite(reference.value) && <g pointerEvents="none">
              <line x1={LEFT} x2={WIDTH - RIGHT} y1={y(reference.value)} y2={y(reference.value)} stroke="#a66a0b" strokeDasharray="5 4" />
              <text x={WIDTH - RIGHT - 4} y={Math.max(TOP + 10, y(reference.value) - 6)} textAnchor="end" fill="#80570d" fontSize="10">{reference.label} · {formatValue(reference.value, language)}</text>
            </g>}
            {activeTime !== null && <line x1={x(activeTime)} x2={x(activeTime)} y1={TOP} y2={HEIGHT - BOTTOM}
              stroke="#9aa9b8" strokeDasharray="4 4" pointerEvents="none" />}
            <g className="chart-draw" key={seriesKey}>
            {seriesBridge && bridgeStart && bridgeEnd && bridgeStart.time < bridgeEnd.time &&
              <line x1={x(bridgeStart.time)} y1={y(bridgeStart.values[metric])}
                x2={x(bridgeEnd.time)} y2={y(bridgeEnd.values[metric])}
                stroke={seriesBridge.color} strokeWidth="2" strokeDasharray="6 4"
                vectorEffect="non-scaling-stroke" pointerEvents="none" aria-hidden="true" />}
            {[...series].sort((a, b) => Number(a.provider === highlightedProvider) - Number(b.provider === highlightedProvider)).map(({ provider, bound, points: providerPoints }) => {
              const emphasized = provider === highlightedProvider;
              if (bars) return <g key={`${provider}-${bound}`} data-provider={provider}
                data-highlighted={emphasized ? 'true' : undefined} data-chart-type="bars">
                {providerPoints.map(point => {
                  const slot = barSlots?.get(point.time)?.get(provider);
                  if (!slot || bound !== 'max') return null;
                  const value = point.values[metric];
                  const top = y(value);
                  const height = y(0) - top;
                  const partial = Boolean(point.coverage?.[metric]);
                  return <rect key={point.time} className="forecast-bar" data-time={point.time} data-value={value}
                    x={slot.x} y={top} width={slot.width} height={height}
                    fill={colors[provider]} fillOpacity={emphasized ? 1 : 0.55}
                    stroke={colors[provider]} strokeWidth={Math.min(emphasized ? 1.5 : 0.35, slot.width * 0.25)}
                    strokeDasharray={partial ? '2 2' : undefined}>
                    <title>{`${providerLabel(provider)} · ${timeFormatter.dateTime(point.time)} · ${formatMetricValue(metric, value, units, language)} ${metricUnit(metric, units)}${partial ? ` · ${t('Partial day', language)}` : ''}`}</title>
                  </rect>;
                })}
              </g>;
              // Gaps in a provider's timestamps remain gaps in its line.
              const chunks: ChartPoint[][] = [];
              const intervals = providerPoints.slice(1).map((point, index) => point.time - providerPoints[index].time)
                .filter((interval) => interval > 0).sort((a, b) => a - b);
              const cadence = intervals[Math.floor(intervals.length / 2)] ?? 60 * 60 * 1000;
              for (const point of providerPoints) {
                if (!chunks.length || point.time - chunks[chunks.length - 1].at(-1)!.time > (maxGapMs ?? Math.max(2 * 60 * 60 * 1000, cadence * 1.5))) chunks.push([]);
                chunks.at(-1)!.push(point);
              }
              return <g key={`${provider}-${bound}`} fill="none" stroke={colors[provider]}
                data-provider={provider} data-highlighted={provider === highlightedProvider ? 'true' : undefined}
                strokeWidth={emphasized ? (bound === 'min' ? 2.5 : 3.5) : (bound === 'min' ? 1.5 : 2)}
                data-chart-type="lines"
                strokeDasharray={bound === 'min' && secondaryPoints ? '6 4' : undefined}
                strokeLinejoin="round">
                {chunks.map((chunk, index) => chunk.length === 1
                  ? <circle key={index} cx={x(chunk[0].time)} cy={y(chunk[0].values[metric])} r={emphasized ? 4.5 : 3} fill={colors[provider]} />
                  : <path key={index} d={chunk.map((point, position) =>
                    `${position === 0 ? 'M' : 'L'}${x(point.time).toFixed(2)} ${y(point.values[metric]).toFixed(2)}`).join(' ')} vectorEffect="non-scaling-stroke" />)}
                {providerPoints.filter((point) => point.coverage?.[metric]).map((point) => <circle key={`partial-${point.time}`}
                  cx={x(point.time)} cy={y(point.values[metric])} r="4" fill="white" strokeWidth="2" strokeDasharray="none" />)}
                {directionMetric && bound === 'max' && providerPoints
                  .filter((point) => Number.isFinite(point.values[directionMetric]))
                  .map((point) => <WindArrow key={point.time}
                    x={x(point.time)} y={y(point.values[metric])}
                    angle={point.values[directionMetric]} />)}
              </g>;
            })}
            </g>
            {!directionMetric && !bars && active.map(({ provider, bound, point }) => <circle key={`${provider}-${bound}`}
              cx={x(point!.time)} cy={y(point!.values[metric])}
              r="5" fill={bound === 'min' && secondaryPoints ? 'white' : colors[provider]}
              stroke={colors[provider]} strokeWidth="2" pointerEvents="none" />)}
          </svg>
          <div className="forecast-chart-values" aria-live="off" tabIndex={activeTime === null ? undefined : 0}
            role="group" aria-label={t('Selected chart values', language)}>
            {activeTime !== null && <>
              <time dateTime={new Date(activeTime).toISOString()}>{timeFormatter.dateTime(activeTime)}</time>
              <div className="forecast-chart-readings">{active.map(({ provider, bound, point }) => <span key={`${provider}-${bound}`}>
                <i style={{ background: colors[provider] }} />
                {providerLabel(provider)}{secondaryPoints ? ` ${t(bound === 'max' ? 'Maximum' : 'Minimum', language)}` : ''} <strong>{formatMetricValue(metric, point!.values[metric], units, language)}{metricUnit(metric, units) ? ` ${metricUnit(metric, units)}` : ''}</strong>
                {directionMetric && Number.isFinite(point!.values[directionMetric]) &&
                  <span>· {formatValue(((point!.values[directionMetric] % 360) + 360) % 360, language)}°</span>}
              </span>)}</div>
            </>}
          </div>
          {summary && <div className="forecast-chart-summary">{summary}</div>}
    </section>
  );
}

function WindArrow({ x, y, angle }: { x: number; y: number; angle: number }) {
  // The unrotated arrow points north. SVG positive rotation is clockwise, so
  // the backend's meteorological bearing maps directly onto the glyph.
  const degrees = ((angle % 360) + 360) % 360;
  return <g transform={`translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${degrees})`}
    pointerEvents="none" aria-hidden="true">
    <path d="M0 5 V-5 M-4 -1 L0 -5 L4 -1" stroke="white" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M0 5 V-5 M-4 -1 L0 -5 L4 -1" stroke="#000000" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </g>;
}
