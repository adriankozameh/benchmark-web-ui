import { useMemo } from 'react';
import type { DisplayUnits, ForecastProductsResponse, UserLanguage } from '@benchmark/domain';
import { locale, t } from '../language';
import { MetricChart, type ChartPoint } from './ForecastDashboard';
import { createDayFormatter } from './DiseaseRiskTimeline';
import { POWDERY_MILDEW, POWDERY_MILDEW_HINT, POWDERY_MILDEW_HIGH, powderyMildewLevel, powderyMildewPeak, powderyMildewValue, type PowderyMildewDay } from './powderyMildew';

const DAY_GAP_MS = 26 * 3_600_000, PROVIDER = 'UNIFIER';
const RISK_LABELS = { high: 'High risk forecast', moderate: 'Moderate risk forecast', low: 'Low risk forecast',
  incomplete: 'Low risk in available days', unknown: 'Risk unknown' };
// High shares the style of the other cards' "Risk forecast".
const RISK_STYLES = { high: 'forecast', moderate: 'moderate', low: 'clear', incomplete: 'incomplete', unknown: 'unknown' };

export function PowderyMildewCard({ data, days, loading, error, units, language }: {
  data: ForecastProductsResponse | null; days: PowderyMildewDay[]; loading: boolean; error: string | null; units: DisplayUnits; language: UserLanguage;
}) {
  const zone = data?.forecast.timeZone || 'UTC';
  const number = useMemo(() => new Intl.NumberFormat(locale(language), { maximumFractionDigits: 2 }), [language]);
  const points = useMemo<ChartPoint[]>(() => (data?.products.daily ?? []).map(({ localDate, utcDateTime, values }) => {
    const value = powderyMildewValue(values);
    return { utcDateTime, values: value === null ? values : { ...values, [POWDERY_MILDEW]: value },
      localDateTime: localDate, provider: PROVIDER, hoursFrom0Time: null, time: Date.parse(utcDateTime) };
  }), [data]);
  const peak = powderyMildewPeak(days);
  const day = useMemo(() => createDayFormatter(language), [language]);
  const dayLabel = (date: string) => date === days[0]?.date ? t('Today', language) : day(date);
  const nextHigh = days.find(item => item.level === 'high')?.date;
  const level = peak && powderyMildewLevel(peak.value);
  const risk = !level ? 'unknown' : level === 'low' && days.some(item => item.value === null) ? 'incomplete' : level;
  const title = t('Powdery mildew index', language);

  return <article className={`disease-model-card is-${RISK_STYLES[risk]}`} aria-label={title}>
    <header className="disease-card-heading"><div><h4>{title}</h4></div>
      <span className={`disease-status disease-risk-${RISK_STYLES[risk]}`}>{t(RISK_LABELS[risk], language)}</span></header>
    {error && <p className="alert error" role="alert">{error}</p>}
    {data && peak ? <>
      <div className="disease-readings">
        <div className={`disease-reading${nextHigh ? ' is-reached' : ''}`}><span>{t('Next high risk', language)}</span>
          <strong>{nextHigh ? dayLabel(nextHigh) : level ? t('None forecast', language) : '—'}</strong></div>
        <div className={`disease-reading${level === 'high' ? ' is-reached' : ''}`}><span>{t('Forecast peak', language)}</span>
          <strong>{number.format(peak.value)}</strong><small>{dayLabel(peak.date)}</small></div>
      </div>
      <p className="product-note">{t(level ? 'Risk levels follow the UC Davis index for grapes. Check them locally before using them for other crops.'
        : 'These values are outside the 0–100 scale, so no risk level is shown.', language)}</p>
      <div className="disease-chart"><MetricChart metric={POWDERY_MILDEW} title={title} points={points} providers={[PROVIDER]}
        colors={{ [PROVIDER]: '#be3748' }} timeZone={zone} units={units} language={language}
        windowStart={Date.parse(data.forecast.from)} windowEnd={Date.parse(data.forecast.to)} maxGapMs={DAY_GAP_MS}
        reference={level ? { value: POWDERY_MILDEW_HIGH, label: t('High risk', language) } : undefined} /></div>
    </> : !error && <p className="product-note">{t(loading ? 'Loading forecasts…' : POWDERY_MILDEW_HINT, language)}</p>}
  </article>;
}
