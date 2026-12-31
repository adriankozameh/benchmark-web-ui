import { useMemo } from 'react';
import type { DiseaseModelResult, UserLanguage } from '@benchmark/domain';
import { locale, t } from '../language';
import { DISEASE_METRICS, DISEASE_NAMES } from './diseaseModels';
import { datesMissingWeather, type DiseaseRisk, type MissingReason, type RiskDay } from './diseaseRisk';
import { POWDERY_MILDEW_HINT, type PowderyMildewDay, type PowderyMildewLevel } from './powderyMildew';

const LEVEL_LABELS: Record<PowderyMildewLevel, string> = { low: 'Low risk', moderate: 'Moderate risk', high: 'High risk' };

const MISSING_LABELS: Record<MissingReason, string> = { setup: 'Set season start', history: 'Needs 7 complete days',
  baseline: 'Incomplete since start date', weather: 'Missing weather hours', season: 'Before season start',
  spray: 'Before last spray date', none: 'No data' };

type TimelineCell = { date: string; state: 'missing' | 'unrated' | 'low' | 'moderate' | 'high'; label?: string; text: string; needsSetup?: boolean };
export type TimelineRow = { id: string; name: string; cells: TimelineCell[]; hint?: string };

export function createDayFormatter(language: UserLanguage): (date: string) => string {
  const formatter = new Intl.DateTimeFormat(locale(language), { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });
  return date => formatter.format(Date.parse(`${date}T00:00:00Z`));
}

function wholeNumber(value: number, language: UserLanguage): string {
  return new Intl.NumberFormat(locale(language), { maximumFractionDigits: 0 }).format(value);
}

/** Explains the empty boxes of a row, naming the days that have to be completed. */
function missingHint(result: DiseaseModelResult, risk: DiseaseRisk, language: UserLanguage): string | undefined {
  const reasons = new Set(risk.days.map(day => day.missing));
  if (reasons.has('setup')) return t('Set the season start or the last spray date so points can be added up.', language);
  const dates = datesMissingWeather(result, risk.days[0]?.date ?? '').map(createDayFormatter(language)).join('; ');
  if (reasons.has('history')) return `${t(result.dataQuality
    ? 'Each value requires 7 consecutive days with at least 80% usable weather hours per day.'
    : 'Each value adds up 7 complete days in a row.', language)}${dates ? ` ${t('Days with missing hours', language)}: ${dates}.` : ''}`;
  if (reasons.has('baseline')) return t('Some weather hours are missing since the season start or last spray date, so the total is unknown.', language);
  if (reasons.has('weather')) return dates ? `${t('Days with missing hours', language)}: ${dates}.` : undefined;
  return undefined;
}

export function diseaseTimelineRow(result: DiseaseModelResult, risk: DiseaseRisk, language: UserLanguage, observed?: RiskDay): TimelineRow {
  const { model } = result, suffix = DISEASE_METRICS[model.id]?.[0]?.unit === '%' ? '%' : '';
  return { id: model.id, name: t(DISEASE_NAMES[model.id] ?? model.name, language), hint: missingHint(result, risk, language),
    cells: (observed ? [observed, ...risk.days] : risk.days).map(({ date, value, reached, missing }) => ({
      date, state: reached ? 'high' : value === null ? 'missing' : 'low', label: reached ? t('Risk', language) : undefined,
      needsSetup: missing === 'setup',
      text: value === null ? reached ? '' : t(missing === 'history' && result.dataQuality ? 'Needs 7 qualifying days' : MISSING_LABELS[missing ?? 'none'], language)
        : model.id === 'lettuce_downy_mildew' ? t(value === 1 ? 'Met' : 'Not met', language) : `${wholeNumber(value, language)}${suffix}`,
    })) };
}

export function powderyMildewTimelineRow(days: PowderyMildewDay[], language: UserLanguage): TimelineRow {
  return { id: 'powdery_mildew', name: t('Powdery mildew index', language),
    hint: days.some(day => day.value === null && !day.outsideWindow) ? t(POWDERY_MILDEW_HINT, language) : undefined, cells: days.map(({ date, value, level, outsideWindow }) => ({
    date, state: value === null ? 'missing' : level ?? 'unrated', label: level ? t(LEVEL_LABELS[level], language) : undefined,
    text: value === null ? t(outsideWindow ? 'Forecast only' : 'Index unavailable', language) : wholeNumber(value, language),
  })) };
}

/** One row per disease and one column per local day, so risk can be compared across diseases. */
export function DiseaseRiskTimeline({ rows, dates, language, onConfigure, today, observedDate }: {
  rows: TimelineRow[]; dates: string[]; language: UserLanguage; onConfigure?: () => void; today: string; observedDate?: string;
}) {
  const day = useMemo(() => createDayFormatter(language), [language]);
  return <section className="disease-timeline station-form-card">
    <h4>{t('Risk timeline', language)}</h4>
    <div className="product-table-scroll" tabIndex={0} role="region" aria-label={t('Risk timeline', language)}>
      <table>
        <thead><tr><th scope="col">{t('Disease', language)}</th>{dates.map(date =>
          <th scope="col" key={date}>{date === observedDate
            ? <>{t('Observed', language)}<br />{day(date)}</> : date === today ? t('Today', language) : day(date)}</th>)}</tr></thead>
        <tbody>{rows.map(row => <tr key={row.id}>
          <th scope="row">{row.name}</th>
          {row.cells.map(cell => <td key={cell.date}>{cell.needsSetup && onConfigure
            ? <button type="button" className="disease-day is-missing" onClick={onConfigure}>{cell.text}</button>
            : <span className={`disease-day is-${cell.state}`}>{cell.label && <strong>{cell.label}</strong>}{cell.text}</span>}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
    {rows.some(row => row.hint) && <ul className="disease-timeline-hints">{rows.filter(row => row.hint).map(row =>
      <li key={row.id}><strong>{row.name}:</strong> {row.hint}</li>)}</ul>}
    <p className="product-note">{t('Each cell shows the highest value for that local day. Risk means the model threshold is reached.', language)}
      {rows.some(row => row.id === 'powdery_mildew') && <> {t('Powdery mildew uses the UC Davis grape index: up to 30 is low, 60 or more is high, and values between are moderate.', language)}</>}</p>
  </section>;
}
