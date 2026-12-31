import { useMemo, useRef, useState } from 'react';
import { Leaf, SlidersHorizontal } from 'lucide-react';
import { BenchmarkApi, BenchmarkApiError } from '@benchmark/api';
import type { DisplayUnits, ForecastProductsResponse, UserLanguage, WeatherStation } from '@benchmark/domain';
import { errorMessage, locale, t } from '../language';
import { createChartTimeFormatter } from '../chartTime';
import { localDate } from './forecastDaily';
import { DiseaseCard } from './DiseaseCard';
import { DiseaseModelPicker } from './DiseaseModelPicker';
import { DiseaseModelSettings } from './DiseaseModelSettings';
import { DiseaseRiskTimeline, createDayFormatter, diseaseTimelineRow, powderyMildewTimelineRow } from './DiseaseRiskTimeline';
import { DISEASE_NAMES, DISEASE_NOTICES, isModelSelected } from './diseaseModels';
import { assessObservedDay, assessRisk, compareRisk, diseaseHistoryStart, timelineDates } from './diseaseRisk';
import { PowderyMildewCard } from './PowderyMildewCard';
import { isPowderyMildewShown, loadPowderyMildewChoice, powderyMildewDates, powderyMildewDays, savePowderyMildewChoice } from './powderyMildew';
import { useStationDiseases } from './useStationDiseases';
import './stationDiseases.css';

const HISTORY_DAYS = [7, 14, 30, 60, 90, 180, 366];

function failureMessage(cause: unknown, language: UserLanguage): string {
  if (cause instanceof BenchmarkApiError && cause.status === 404)
    return t('Disease models are unavailable. Refresh or contact your administrator.', language);
  if (cause instanceof BenchmarkApiError && cause.status === 403)
    return t('Your account does not have access to these disease model results.', language);
  return errorMessage(cause, language);
}

export function StationDiseasePanel({ api, organizationId, station, days, refreshKey, canManage, units,
  language, onUnauthorized, forecast }: {
  api: BenchmarkApi; organizationId: string; station: WeatherStation; days: number; refreshKey: number;
  canManage: boolean; units: DisplayUnits; language: UserLanguage; onUnauthorized: () => void;
  forecast: { data: ForecastProductsResponse | null; loading: boolean; error: string | null };
}) {
  const [historyDays, setHistoryDays] = useState(30);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsContainer = useRef<HTMLDivElement>(null);
  const diseases = useStationDiseases({ api, organizationId, stationId: station.id,
    stationVersion: station.updatedAt ?? '', days, historyDays, refreshKey, onUnauthorized });
  const { selection, loading, error } = diseases;
  const catalog = diseases.configuration?.catalog ?? [];
  const response = diseases.results?.response ?? null;
  const zone = response?.timeZone || station.timeZone || 'UTC';
  const time = useMemo(() => createChartTimeFormatter(zone, language), [zone, language]);
  const day = useMemo(() => createDayFormatter(language), [language]);
  const count = useMemo(() => new Intl.NumberFormat(locale(language)), [language]);
  const ranked = useMemo(() => response ? response.results.map(result => ({ result, risk: assessRisk(result, response) }))
    .sort((a, b) => compareRisk(a.risk, b.risk)) : [], [response]);
  const rows = ranked.filter(({ result }) => isModelSelected(result.model.id, selection));
  const loaded = new Set(ranked.map(({ result }) => result.model.id));
  const missing = response ? catalog.filter(model => isModelSelected(model.id, selection) && !loaded.has(model.id)) : [];
  const noModels = selection?.length === 0;
  const [powderyChoice, setPowderyChoice] = useState(() => loadPowderyMildewChoice(station.id));
  // Wait for the saved selection so a hidden card does not flash while loading.
  const showPowdery = (diseases.configuration !== null || !diseases.configurationLoading)
    && isPowderyMildewShown(powderyChoice, selection);
  const dates = useMemo(() => response && rows.length > 0 ? timelineDates(response)
    : forecast.data ? powderyMildewDates(forecast.data) : [], [response, rows.length > 0, forecast.data]);
  const observedDate = response?.evaluationDate && dates[0] === response.evaluationDate ? response.evaluationDate : undefined;
  const today = localDate(Date.parse(response?.generatedAt ?? forecast.data?.forecast.from ?? new Date().toISOString()), zone);
  const powderyDays = useMemo(() => forecast.data ? powderyMildewDays(forecast.data, dates) : [], [forecast.data, dates]);
  const powderyCardDays = powderyDays.filter(item => item.date !== observedDate);
  // High risk ranks with the other forecast risks by date; anything lower goes last.
  const highDate = powderyCardDays.find(item => item.level === 'high')?.date;
  const lessUrgent = highDate ? rows.findIndex(({ risk }) => risk.level !== 'current'
    && !(risk.level === 'forecast' && risk.nextDate! <= highDate)) : -1;
  const powderyPosition = lessUrgent < 0 ? rows.length : lessUrgent;
  const choosePowdery = (shown: boolean) => {
    setPowderyChoice(shown);
    savePowderyMildewChoice(station.id, shown);
  };
  const select = async (modelIds: string[] | null, powderyMildew: boolean) => {
    choosePowdery(powderyMildew);
    if (modelIds !== selection && !await diseases.selectModels(modelIds)) choosePowdery(showPowdery);
  };
  // The displayed results may still belong to the previous window while a new one loads.
  const viewStart = response ? diseaseHistoryStart(response, diseases.results!.historyDays) : 0;
  const viewEnd = response ? Date.parse(response.to) : 0;
  const openSettings = () => {
    setSettingsOpen(true);
    requestAnimationFrame(() => settingsContainer.current?.scrollIntoView({ block: 'nearest' }));
  };

  const timeline = rows.map(({ result, risk }) => diseaseTimelineRow(result, risk, language,
    observedDate ? assessObservedDay(result, observedDate, zone) : undefined));
  const cards = response ? rows.map(({ result, risk }) => <DiseaseCard key={result.model.id} result={result} risk={risk} response={response}
    canManage={canManage} onConfigure={openSettings} units={units} language={language} from={viewStart} to={viewEnd} />) : [];
  if (showPowdery) {
    if (powderyDays.length > 0) timeline.splice(powderyPosition, 0, powderyMildewTimelineRow(powderyDays, language));
    cards.splice(powderyPosition, 0, <PowderyMildewCard key="powdery_mildew" {...forecast} days={powderyCardDays} units={units} language={language} />);
  }

  return <section className="station-diseases" aria-labelledby={`disease-heading-${station.id}`}>
    <header className="disease-section-heading"><div><h3 id={`disease-heading-${station.id}`}><Leaf size={20} />{t('Crop disease models', language)}</h3>
      <p>{t('Weather-based estimates for the selected station.', language)}</p></div>
      <div className="disease-actions">
        <label className="field disease-history"><span>{t('History shown', language)}</span><select value={historyDays}
          onChange={event => setHistoryDays(Number(event.target.value))}>{HISTORY_DAYS.map(value =>
            <option value={value} key={value}>{value} {t('days', language)}</option>)}</select></label>
        <button type="button" className="secondary-button" onClick={() => setSettingsOpen(value => !value)}
          aria-expanded={settingsOpen}><SlidersHorizontal size={16} />{t('Model settings', language)}</button>
      </div>
    </header>
    {diseases.configuration && <DiseaseModelPicker catalog={catalog} selection={selection} saving={diseases.pendingSelection !== null}
      error={diseases.selectionError} canManage={canManage} language={language} powderyMildew={showPowdery}
      onSelect={(ids, powderyMildew) => { void select(ids, powderyMildew); }} />}
    <div ref={settingsContainer}><DiseaseModelSettings settings={diseases.configuration?.settings ?? null}
      catalog={catalog} loading={diseases.configurationLoading} error={diseases.configurationError}
      canManage={canManage} units={units} language={language} zone={zone}
      now={response?.generatedAt ?? new Date().toISOString()} open={settingsOpen} onOpenChange={setSettingsOpen}
      onSave={diseases.saveSettings} onRetry={diseases.refresh} /></div>
    {noModels && !showPowdery && <p className="disease-empty">{t('No disease models are selected for this station.', language)}</p>}
    {!noModels && <>
      {error != null && <div className="alert error" role="alert"><span>{failureMessage(error, language)}
        {response && <> {t('Showing the last results.', language)}</>}
        {diseases.willRetry && <> {t('Trying again automatically.', language)}</>}</span>
        <button className="secondary-button" type="button" disabled={loading} onClick={diseases.refresh}>{t('Retry', language)}</button></div>}
      {loading && !response && <p role="status">{t('Loading disease model results…', language)}</p>}
      {response && <>
        <div className="disease-coverage"><span>{t(response.results.some(result => result.dataQuality) ? 'Weather hours available' : 'Weather hours used', language)}: <strong>{count.format(response.weather.usableHours)} / {count.format(response.weather.expectedHours)}</strong></span>
          <span role="status">{loading ? t('Updating results…', language) : <>{t('Updated', language)}: {time.dateTime(response.generatedAt)}</>}</span></div>
        {response.results.some(result => result.dataQuality) && <p className="product-note">
          {t('Models require at least 80% of usable weather hours per local day. Eligible gaps are estimated; original coverage is shown above.', language)}
        </p>}
        {(response.evaluationDate || response.observationCutoff) && <p className="product-note">
          {response.evaluationDate && <>{t('Observation reference day', language)}: <strong>{day(response.evaluationDate)}</strong>. </>}
          {response.observationCutoff && <>{t('Forecast weather starts at', language)}: {time.dateTime(response.observationCutoff)}. </>}
          {t('Dates and times use the station time zone.', language)}
        </p>}
        <div className="disease-notices" role="note">{response.notices.filter(code => code !== 'NO_MODELS_ENABLED').map(code =>
          <p key={code}>{t(DISEASE_NOTICES[code] ?? 'Additional model information needs attention.', language)}</p>)}</div>
      </>}
    </>}
    {timeline.length > 0 && <DiseaseRiskTimeline rows={timeline} dates={dates} language={language} today={today} observedDate={observedDate}
      onConfigure={canManage ? openSettings : undefined} />}
    {(!noModels || showPowdery) && <div className="disease-model-grid" aria-busy={loading}>
      {cards}
      {missing.map(model => <article key={model.id} className="disease-model-card">
        <h4>{t(DISEASE_NAMES[model.id] ?? model.name, language)}</h4>
        <p>{t(loading || diseases.pendingSelection ? 'Loading disease model results…' : 'Result unavailable', language)}</p>
      </article>)}
    </div>}
  </section>;
}
