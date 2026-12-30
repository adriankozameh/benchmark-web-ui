import { useMemo, useState, type ReactNode } from 'react';
import type { DiseaseModelResult, DisplayUnits, StationDiseaseResponse, UserLanguage } from '@benchmark/domain';
import { createChartTimeFormatter } from '../chartTime';
import { locale, t } from '../language';
import { MetricChart } from './ForecastDashboard';
import { createDayFormatter } from './DiseaseRiskTimeline';
import { DISEASE_METRICS, DISEASE_NAMES, DISEASE_NOTICES, diseaseMetrics, diseasePlotPoints,
  diseaseSampleValue, diseaseStatusLabel, primaryDiseaseMetric, visibleDiseaseEvents } from './diseaseModels';
import { riskThreshold, type DiseaseRisk, type RiskLevel } from './diseaseRisk';

const OBSERVED_COLOR = '#2479ab', FORECAST_COLOR = '#be3748';
const HOUR_MS = 3_600_000, EVENTS_PAGE = 30;
const LETTUCE = 'lettuce_downy_mildew';

const RISK_LABELS: Record<RiskLevel, string> = { current: 'At risk now', forecast: 'Risk forecast', unknown: 'Risk unknown',
  incomplete: 'No risk in available days', clear: 'No risk forecast' };
const SEVERITIES: Record<string, string> = { light: 'Light', moderate: 'Moderate', severe: 'Severe', threshold_reached: 'Threshold reached' };
const EVENT_UNITS: Record<string, string> = { spinach_downy_mildew: 'infection units', [LETTUCE]: 'h',
  citrus_alternaria_alter_rater: 'points', almond_alternaria_dsv: 'DSV', pistachio_alternaria_dsv: 'DSV' };

type CardProps = {
  result: DiseaseModelResult; response: StationDiseaseResponse; units: DisplayUnits; language: UserLanguage; from: number; to: number;
};

export function DiseaseCard({ risk, canManage, onConfigure, ...props }: CardProps & {
  risk: DiseaseRisk; canManage: boolean; onConfigure: () => void;
}) {
  const { result, response, language } = props, { model } = result;
  const [expanded, setExpanded] = useState(false);
  const time = useMemo(() => createChartTimeFormatter(response.timeZone, language), [response.timeZone, language]);
  const day = useMemo(() => createDayFormatter(language), [language]);
  const number = new Intl.NumberFormat(locale(language), { maximumFractionDigits: 2 });
  const isLettuce = model.id === LETTUCE;
  const unit = isLettuce ? '' : DISEASE_METRICS[model.id]?.[0]?.unit ?? '';
  const threshold = riskThreshold(result);
  const reached = (value: number | null) => value !== null && threshold !== null && value >= threshold;
  const observed = diseaseSampleValue(result.latestObserved, primaryDiseaseMetric(result));
  const today = risk.days[0]?.date;
  const dayLabel = (date: string) => date === today ? t('Today', language) : day(date);
  const amount = (value: number) => isLettuce ? t(value === 1 ? 'Conditions met' : 'Conditions not met', language)
    : <>{number.format(value)}{unit && <small> {t(unit, language)}</small>}</>;
  const name = t(DISEASE_NAMES[model.id] ?? model.name, language);

  return <article className={`disease-model-card is-${risk.level}`} aria-label={name}>
    <header className="disease-card-heading"><div><h4>{name}</h4><p>{model.target}</p></div>
      <span className={`disease-status disease-risk-${risk.level}`}>{t(RISK_LABELS[risk.level], language)}</span></header>
    <div className="disease-readings">
      <Reading label={t('Next forecast risk', language)} reached={risk.nextDate !== null}
        value={risk.nextDate ? dayLabel(risk.nextDate) : risk.level === 'unknown' ? '—' : t('None forecast', language)} />
      {isLettuce
        ? <Reading label={t('Days with conditions met', language)} reached={risk.daysReached > 0}
          value={risk.daysWithValue ? `${risk.daysReached} / ${risk.days.length}` : '—'} />
        : <Reading label={t('Forecast peak', language)} reached={reached(risk.peak?.value ?? null)}
          value={risk.peak ? amount(risk.peak.value) : '—'} detail={risk.peak ? dayLabel(risk.peak.date) : undefined} />}
      <Reading label={t('Latest observed result', language)} reached={reached(observed)}
        value={observed === null ? '—' : amount(observed)}
        detail={observed === null ? t('Result unavailable', language)
          : model.timestep === 'daily' ? day(result.latestObserved!.localDate) : time.dateTime(result.latestObserved!.time)} />
    </div>
    <div className="disease-card-facts">
      {threshold !== null && !isLettuce && <span>{t('Threshold', language)}: <strong>{number.format(threshold)} {t(unit, language)}</strong></span>}
      <span>{t('Days with data', language)}: <strong>{risk.daysWithValue} / {risk.days.length}</strong></span>
      <span>{t(diseaseStatusLabel(result), language)}</span>
      {result.dataQuality && <>
        <span>{t('Original weather hours', language)}: <strong>{number.format(result.dataQuality.usableHours)} / {number.format(result.dataQuality.expectedHours)}</strong></span>
        <span>{t('Estimated weather hours', language)}: <strong>{number.format(result.dataQuality.estimatedHours)}</strong></span>
        <span>{t('Minimum daily coverage', language)}: <strong>{number.format(result.dataQuality.minimumDailyCoveragePercent)}%</strong></span>
      </>}
    </div>
    {result.notices.map(code => <p className="disease-card-note" key={code}>{t(DISEASE_NOTICES[code] ?? 'Additional model information needs attention.', language)}</p>)}
    {result.status === 'NO_DATA' && <p className="disease-card-note">{t('No complete result is available for this station and period.', language)}</p>}
    <DiseaseChart {...props} />
    <div className="disease-actions">
      <button type="button" className="secondary-button" aria-expanded={expanded} aria-controls={`disease-detail-${model.id}`}
        onClick={() => setExpanded(value => !value)}>{t(expanded ? 'Hide events and model information' : 'Events and model information', language)}</button>
      {canManage && result.status === 'NEEDS_CONFIGURATION' && <button className="secondary-button" type="button"
        onClick={onConfigure}>{t('Set accumulation dates', language)}</button>}
    </div>
    <div id={`disease-detail-${model.id}`} className="disease-model-details" hidden={!expanded}>
      {expanded && <DiseaseDetails {...props} />}
    </div>
  </article>;
}

function Reading({ label, value, detail, reached }: { label: string; value: ReactNode; detail?: string; reached: boolean }) {
  return <div className={`disease-reading${reached ? ' is-reached' : ''}`}>
    <span>{label}</span><strong>{value}</strong>{detail && <small>{detail}</small>}
  </div>;
}

function DiseaseChart({ result, response, language, units, from, to }: CardProps) {
  const [selected, setSelected] = useState(() => primaryDiseaseMetric(result));
  const metrics = diseaseMetrics(result), primary = primaryDiseaseMetric(result);
  const metric = metrics.find(item => item.key === selected) ?? metrics.find(item => item.key === primary) ?? metrics[0];
  const observed = t('Observed', language), forecast = t('Forecast', language);
  const points = useMemo(() => metric ? diseasePlotPoints(result, metric, units, observed, forecast, from, to) : [],
    [result, metric?.key, units, observed, forecast, from, to]);
  const threshold = metric?.unit === '%' || metric?.key === primary ? riskThreshold(result) : null;
  const number = new Intl.NumberFormat(locale(language), { maximumFractionDigits: 3 });
  return <div className="disease-chart">
    {metrics.length > 0 && <label className="field disease-metric-select"><span>{t('Chart metric', language)}</span>
      <select value={metric?.key ?? ''} onChange={event => setSelected(event.target.value)}>{metrics.map(item =>
        <option value={item.key} key={item.key}>{t(item.label, language)}</option>)}</select></label>}
    {metric && points.length > 0 ? <>
      <div className="disease-chart-legend"><span><i style={{ background: OBSERVED_COLOR }} />{observed}</span>
        <span><i style={{ background: FORECAST_COLOR }} />{forecast}</span>
        {threshold !== null && <span><i className="disease-threshold-line" />{t('Threshold', language)} {number.format(threshold)}</span>}</div>
      <MetricChart metric={metric.unit === 'temperature' ? 'TEMPERATURE' : 'DISEASE_VALUE'}
        title={`${t(metric.label, language)}${metric.unit && metric.unit !== 'temperature' ? ` (${t(metric.unit, language)})` : ''}`}
        points={points} providers={[observed, forecast]} colors={{ [observed]: OBSERVED_COLOR, [forecast]: FORECAST_COLOR }}
        seriesBridge={{ from: observed, to: forecast, color: OBSERVED_COLOR }}
        timeZone={response.timeZone} units={units} language={language} windowStart={from} windowEnd={to}
        maxGapMs={result.model.timestep === 'daily' ? 26 * HOUR_MS : 1.5 * HOUR_MS}
        reference={threshold === null ? undefined : { value: threshold, label: t('Threshold', language) }}
        annotation={<p>{t((result.dataQuality?.estimatedHours ?? 0) > 0
          ? 'This result includes estimated missing weather hours. Forecast values are estimates.'
          : 'Missing values remain gaps. Forecast values are estimates.', language)}</p>} />
    </> : <p className="product-note">{t('No usable chart values are available for this metric and period.', language)}</p>}
  </div>;
}

function DiseaseDetails({ result, response, language, from, to }: CardProps) {
  const [limit, setLimit] = useState(EVENTS_PAGE);
  const { model } = result, events = visibleDiseaseEvents(result.events, from, to);
  const time = useMemo(() => createChartTimeFormatter(response.timeZone, language), [response.timeZone, language]);
  const number = new Intl.NumberFormat(locale(language), { maximumFractionDigits: 3 });
  return <>
    <h5>{t('Model events', language)}</h5>
    <p className="product-note">{t('Forecast events appear first. Daily event dates identify the evaluated local day.', language)}</p>
    {events.length === 0 ? <p>{t('No model events in this window.', language)}</p> : <>
      <div className="product-table-scroll" tabIndex={0} role="region" aria-label={t('Model events', language)}>
        <table><thead><tr><th>{t('Station local time', language)}</th><th>{t('Source', language)}</th>
          <th>{t('Event', language)}</th><th>{t('Severity', language)}</th><th>{t('Value', language)}</th></tr></thead>
          <tbody>{events.slice(0, limit).map((event, index) => <tr key={`${event.time}-${event.start}-${index}`}>
            <td><time dateTime={event.time}>{time.dateTime(event.time)}</time></td><td>{t(event.forecast ? 'Forecast' : 'Observed', language)}</td>
            <td>{t(event.kind === 'infection' ? 'Infection conditions' : event.kind === 'threshold' ? 'Threshold crossing' : event.kind, language)}</td>
            <td>{t(SEVERITIES[event.severity] ?? event.severity, language)}</td><td>{number.format(event.value)} {t(EVENT_UNITS[model.id] ?? '', language)}</td>
          </tr>)}</tbody></table>
      </div>{events.length > limit && <button className="secondary-button" type="button" onClick={() => setLimit(value => value + EVENTS_PAGE)}>{t('Show more events', language)}</button>}
    </>}
    <div className="disease-model-information"><h5>{t('About this model', language)}</h5>
      <p>{t('These weather-based models require local validation.', language)}</p>
      {model.id === 'pistachio_alternaria_dsv' && <p>{t('Uses the almond severity table; validate the threshold for local pistachio orchards.', language)}</p>}
      {model.id === LETTUCE && <p>{t('Uses morning wetness and mean-temperature rules; this implementation includes approximations.', language)}</p>}
      {model.id === 'spinach_downy_mildew' && <p>{t('Uses a generic temperature and wetness response that needs local calibration.', language)}</p>}
      {model.id === 'citrus_alternaria_alter_rater' && <p>{t('California disease presence and cultivar applicability still need verification.', language)}</p>}
      <p>{t('Scientific target', language)}: {model.target}</p>
      <ul>{model.references.map(reference => <li key={reference}>{reference}</li>)}</ul>
    </div>
  </>;
}
