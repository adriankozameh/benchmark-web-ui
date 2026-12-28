import { useMemo, useRef, useState } from 'react';
import { Leaf, SlidersHorizontal } from 'lucide-react';
import { BenchmarkApi, BenchmarkApiError } from '@benchmark/api';
import type { DiseaseModelResult, DiseaseSample, DisplayUnits, StationDiseaseResponse, UserLanguage, WeatherStation } from '@benchmark/domain';
import { errorMessage, locale, t } from '../language';
import { createChartTimeFormatter } from '../chartTime';
import { MetricChart } from './ForecastDashboard';
import { addDays, localDate, zonedMidnight } from './forecastDaily';
import { DiseaseModelSettings } from './DiseaseModelSettings';
import { useStationDiseases } from './useStationDiseases';
import { DISEASE_NAMES, DISEASE_METRICS, DISEASE_NOTICES, diseaseMetrics, diseasePlotPoints,
  diseaseSampleValue, diseaseThreshold, primaryDiseaseMetric, visibleDiseaseEvents } from './diseaseModels';
import './stationDiseases.css';

const STATUS_LABELS = { READY: 'Data ready', PARTIAL: 'Incomplete data', NO_DATA: 'No usable result', NEEDS_CONFIGURATION: 'Setup required' };
const SEVERITIES: Record<string, string> = { light: 'Light', moderate: 'Moderate', severe: 'Severe', threshold_reached: 'Threshold reached' };

function failureMessage(cause: unknown, language: UserLanguage): string {
  if (cause instanceof BenchmarkApiError && cause.status === 404)
    return t('Disease models are unavailable. Refresh or contact your administrator.', language);
  if (cause instanceof BenchmarkApiError && cause.status === 403)
    return t('Your account does not have access to these disease model results.', language);
  return errorMessage(cause, language);
}

export function StationDiseasePanel({ api, organizationId, station, days, refreshKey, canManage, units,
  language, onUnauthorized }: {
  api: BenchmarkApi; organizationId: string; station: WeatherStation; days: number; refreshKey: number;
  canManage: boolean; units: DisplayUnits; language: UserLanguage; onUnauthorized: () => void;
}) {
  const [historyDays, setHistoryDays] = useState(30), [expandedId, setExpandedId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsContainer = useRef<HTMLDivElement>(null);
  const modelData = useStationDiseases({ api, organizationId, stationId: station.id,
    stationVersion: station.updatedAt ?? '', days, historyDays, expandedModelId: expandedId, refreshKey, onUnauthorized });
  const response = modelData.response;
  const zone = response?.timeZone || station.timeZone || 'UTC';
  const time = useMemo(() => createChartTimeFormatter(zone, language), [zone, language]);
  const count = useMemo(() => new Intl.NumberFormat(locale(language)), [language]);
  const viewStart = response ? zonedMidnight(addDays(localDate(Date.parse(response.generatedAt), zone), -historyDays), zone) : 0;
  const viewEnd = response ? Date.parse(response.to) : 0;
  const openSettings = () => {
    setSettingsOpen(true);
    requestAnimationFrame(() => settingsContainer.current?.scrollIntoView({ block: 'nearest' }));
  };
  return <section className="station-diseases" aria-labelledby={`disease-heading-${station.id}`}>
    <header className="disease-section-heading"><div><h3 id={`disease-heading-${station.id}`}><Leaf size={20} />{t('Crop disease models', language)}</h3>
      <p>{t('Weather-based estimates for the selected station.', language)}</p></div>
      <div className="disease-actions">
        <label className="field disease-history"><span>{t('History shown', language)}</span><select value={historyDays}
          onChange={event => setHistoryDays(Number(event.target.value))}>{[7, 14, 30, 60, 90, 180, 366].map(value =>
            <option value={value} key={value}>{value} {t('days', language)}</option>)}</select></label>
        <button type="button" className="secondary-button" onClick={() => setSettingsOpen(value => !value)}
          aria-expanded={settingsOpen}><SlidersHorizontal size={16} />{t('Model settings', language)}</button>
      </div>
    </header>
    <div ref={settingsContainer}><DiseaseModelSettings settings={modelData.configuration?.settings ?? null}
      catalog={modelData.configuration?.catalog ?? []} loading={modelData.configurationLoading} error={modelData.configurationError}
      canManage={canManage} units={units} language={language} zone={zone}
      now={response?.generatedAt ?? new Date().toISOString()} open={settingsOpen} onOpenChange={setSettingsOpen}
      onSave={modelData.saveSettings} onRetry={modelData.refresh} /></div>
    {modelData.loading && <p role="status">{t('Loading disease model results…', language)}</p>}
    {modelData.error != null && <div className="alert error" role="alert"><span>{failureMessage(modelData.error, language)}</span>
      <button className="secondary-button" type="button" onClick={modelData.refresh}>{t('Retry', language)}</button></div>}
    {response && <>
      <div className="disease-coverage"><span>{t('Weather hours used', language)}: <strong>{count.format(response.weather.usableHours)} / {count.format(response.weather.expectedHours)}</strong></span>
        <span>{t('Updated', language)}: {time.dateTime(response.generatedAt)}</span></div>
      <div className="disease-notices" role="note">{response.notices.filter(code => code !== 'NO_MODELS_ENABLED').map(code =>
        <p key={code}>{t(DISEASE_NOTICES[code] ?? 'Additional model information needs attention.', language)}</p>)}</div>
      {response.results.length === 0 && <div className="disease-empty"><p>{t('No disease models are selected for this station.', language)}</p>
        {canManage && <button className="secondary-button" type="button" onClick={openSettings}>{t('Choose models', language)}</button>}</div>}
      <div className="disease-model-grid">{response.results.map(result => <DiseaseCard key={result.model.id} result={result}
        fullResult={modelData.fullResponse?.results.find(model => model.model.id === result.model.id) ?? null}
        response={response} expanded={expandedId === result.model.id} onToggle={() => setExpandedId(current => current === result.model.id ? null : result.model.id)}
        detailsLoading={modelData.detailsLoading} detailsError={modelData.detailsError} onRetry={modelData.retryDetails}
        canManage={canManage} onConfigure={openSettings} units={units} language={language} from={viewStart} to={viewEnd} />)}</div>
    </>}
  </section>;
}

function DiseaseCard({ result, fullResult, response, expanded, onToggle, detailsLoading, detailsError, onRetry,
  canManage, onConfigure, units, language, from, to }: {
  result: DiseaseModelResult; fullResult: DiseaseModelResult | null; response: StationDiseaseResponse;
  expanded: boolean; onToggle: () => void; detailsLoading: boolean; detailsError: unknown; onRetry: () => void;
  canManage: boolean; onConfigure: () => void; units: DisplayUnits; language: UserLanguage; from: number; to: number;
}) {
  const metric = primaryDiseaseMetric(result), threshold = diseaseThreshold(result);
  const unit = result.model.id === 'lettuce_downy_mildew' ? '' : DISEASE_METRICS[result.model.id]?.[0]?.unit ?? '';
  const time = useMemo(() => createChartTimeFormatter(response.timeZone, language), [response.timeZone, language]);
  const number = new Intl.NumberFormat(locale(language), { maximumFractionDigits: 2 });
  const events = visibleDiseaseEvents(result.events, from, to), forecastCount = events.filter(event => event.forecast).length;
  const name = t(DISEASE_NAMES[result.model.id] ?? result.model.name, language);
  const readout = (sample: DiseaseSample | null, label: string) => {
    const value = diseaseSampleValue(sample, metric), reached = value !== null && threshold !== null && value >= threshold;
    const text = value === null ? '—' : metric === 'infection' ? t(value === 1 ? 'Conditions met' : 'Conditions not met', language) : number.format(value);
    return <div className={`disease-reading${reached ? ' is-reached' : ''}`}>
      <span>{t(label, language)}</span><strong>{text}{value !== null && unit && <small> {t(unit, language)}</small>}</strong>
      {sample && value !== null ? <time dateTime={sample.time}>{result.model.timestep === 'daily' ? sample.localDate : time.dateTime(sample.time)}</time>
        : <small>{t('Result unavailable', language)}</small>}
      {reached && <span className="disease-reached">{t('Threshold reached', language)}</span>}
    </div>;
  };
  return <article className={`disease-model-card${expanded ? ' is-expanded' : ''}`} aria-label={name}>
    <header className="disease-card-heading"><div><h4>{name}</h4><p>{result.model.target}</p></div>
      <span className={`disease-status disease-status-${result.status.toLowerCase()}`}>{t(STATUS_LABELS[result.status] ?? 'Result unavailable', language)}</span></header>
    <div className="disease-readings">{readout(result.latestObserved, 'Latest observed result')}{readout(result.latestForecast, 'Latest forecast result')}</div>
    <div className="disease-card-facts">{threshold !== null && <span>{t('Threshold', language)}: <strong>{number.format(threshold)} {t(unit, language)}</strong></span>}
      <span>{t('Forecast events', language)}: <strong>{forecastCount}</strong></span></div>
    {result.notices.map(code => <p className="disease-card-note" key={code}>{t(DISEASE_NOTICES[code] ?? 'Additional model information needs attention.', language)}</p>)}
    {result.status === 'NO_DATA' && <p className="disease-card-note">{t('No complete result is available for this station and period.', language)}</p>}
    <div className="disease-actions">
      <button type="button" className="secondary-button" aria-expanded={expanded} aria-controls={`disease-detail-${result.model.id}`}
        onClick={onToggle}>{t(expanded ? 'Hide model details' : 'View model details', language)}</button>
      {canManage && result.status === 'NEEDS_CONFIGURATION' && <button className="secondary-button" type="button" onClick={onConfigure}>{t('Set accumulation dates', language)}</button>}
    </div>
    {expanded && <div id={`disease-detail-${result.model.id}`} className="disease-model-details">
      {detailsLoading && !fullResult && <p role="status">{t('Loading model charts…', language)}</p>}
      {detailsError != null && <div className="alert error" role="alert"><span>{failureMessage(detailsError, language)}</span>
        <button type="button" className="secondary-button" onClick={onRetry}>{t('Retry', language)}</button></div>}
      {fullResult && <DiseaseDetails key={result.model.id} result={fullResult} response={response} language={language} units={units} from={from} to={to} />}
    </div>}
  </article>;
}

function DiseaseDetails({ result, response, language, units, from, to }: {
  result: DiseaseModelResult; response: StationDiseaseResponse; language: UserLanguage; units: DisplayUnits; from: number; to: number;
}) {
  const metrics = diseaseMetrics(result), [selectedMetric, setSelectedMetric] = useState('');
  const [eventLimit, setEventLimit] = useState(30);
  const metric = metrics.find(item => item.key === selectedMetric) ?? metrics[0];
  const observed = t('Observed', language), forecast = t('Forecast', language);
  const points = useMemo(() => metric ? diseasePlotPoints(result, metric, units, observed, forecast, from, to) : [],
    [result, metric, units, observed, forecast, from, to]);
  const threshold = metric?.unit === '%' ? 100 : metric?.key === primaryDiseaseMetric(result) ? diseaseThreshold(result) : null;
  const events = visibleDiseaseEvents(result.events, from, to);
  const time = useMemo(() => createChartTimeFormatter(response.timeZone, language), [response.timeZone, language]);
  const number = new Intl.NumberFormat(locale(language), { maximumFractionDigits: 3 });
  const eventUnit = result.model.id === 'spinach_downy_mildew' ? 'infection units'
    : result.model.id === 'lettuce_downy_mildew' ? 'h' : result.model.id === 'citrus_alternaria_alter_rater' ? 'points'
      : result.model.id === 'almond_alternaria_dsv' || result.model.id === 'pistachio_alternaria_dsv' ? 'DSV' : '';
  return <>
    {metrics.length > 0 && <label className="field disease-metric-select"><span>{t('Chart metric', language)}</span>
      <select value={metric?.key ?? ''} onChange={event => setSelectedMetric(event.target.value)}>{metrics.map(item =>
        <option value={item.key} key={item.key}>{t(item.label, language)}</option>)}</select></label>}
    <div className="disease-chart-legend"><span><i style={{ background: '#2479ab' }} />{observed}</span>
      <span><i style={{ background: '#be3748' }} />{forecast}</span>
      {threshold !== null && <span><i className="disease-threshold-line" />{t('Threshold', language)} {number.format(threshold)}</span>}</div>
    {metric && points.length > 0 ? <MetricChart metric={metric.unit === 'temperature' ? 'TEMPERATURE' : 'DISEASE_VALUE'}
      title={`${t(metric.label, language)}${metric.unit && metric.unit !== 'temperature' ? ` (${t(metric.unit, language)})` : ''}`}
      points={points} providers={[observed, forecast]} colors={{ [observed]: '#2479ab', [forecast]: '#be3748' }}
      timeZone={response.timeZone} units={units} language={language} windowStart={from} windowEnd={to}
      maxGapMs={result.model.timestep === 'daily' ? 26 * 3600000 : 1.5 * 3600000}
      reference={threshold === null ? undefined : { value: threshold, label: t('Threshold', language) }}
      annotation={<p>{t('Missing values remain gaps. Forecast values are estimates.', language)}</p>} />
      : <p className="product-note">{t('No usable chart values are available for this metric and period.', language)}</p>}
    <h5>{t('Model events', language)}</h5>
    <p className="product-note">{t('Forecast events appear first. Daily event dates identify the evaluated local day.', language)}</p>
    {events.length === 0 ? <p>{t('No model events in this window.', language)}</p> : <>
      <div className="product-table-scroll" tabIndex={0} role="region" aria-label={t('Model events', language)}>
        <table><thead><tr><th>{t('Station local time', language)}</th><th>{t('Source', language)}</th>
          <th>{t('Event', language)}</th><th>{t('Severity', language)}</th><th>{t('Value', language)}</th></tr></thead>
          <tbody>{events.slice(0, eventLimit).map((event, index) => <tr key={`${event.time}-${event.start}-${index}`}>
            <td><time dateTime={event.time}>{time.dateTime(event.time)}</time></td><td>{event.forecast ? forecast : observed}</td>
            <td>{t(event.kind === 'infection' ? 'Infection conditions' : event.kind === 'threshold' ? 'Threshold crossing' : event.kind, language)}</td>
            <td>{t(SEVERITIES[event.severity] ?? event.severity, language)}</td><td>{number.format(event.value)} {t(eventUnit, language)}</td>
          </tr>)}</tbody></table>
      </div>{events.length > eventLimit && <button className="secondary-button" type="button" onClick={() => setEventLimit(value => value + 30)}>{t('Show more events', language)}</button>}
    </>}
    <details className="disease-model-information"><summary>{t('About this model', language)}</summary>
      <p>{t('These weather-based models require local validation.', language)}</p>
      {result.model.id === 'pistachio_alternaria_dsv' && <p>{t('Uses the almond severity table; validate the threshold for local pistachio orchards.', language)}</p>}
      {result.model.id === 'lettuce_downy_mildew' && <p>{t('Uses morning wetness and mean-temperature rules; this implementation includes approximations.', language)}</p>}
      {result.model.id === 'spinach_downy_mildew' && <p>{t('Uses a generic temperature and wetness response that needs local calibration.', language)}</p>}
      {result.model.id === 'citrus_alternaria_alter_rater' && <p>{t('California disease presence and cultivar applicability still need verification.', language)}</p>}
      <p>{t('Scientific target', language)}: {result.model.target}</p>
      <ul>{result.model.references.map(reference => <li key={reference}>{reference}</li>)}</ul>
    </details>
  </>;
}
