import { useEffect, useRef, useState } from 'react';
import type { DiseaseModelMetadata, DiseaseSettings, DisplayUnits, UserLanguage } from '@benchmark/domain';
import { errorMessage, t } from '../language';
import { useUnsavedChanges } from '../unsavedChanges';
import { zonedMidnight } from './forecastDaily';
import { SuccessCheck } from './motion/SuccessCheck';
import { buildDiseaseSettings, CITRUS_MODEL, diseaseDate, diseaseDateLimits, diseaseDraft,
  DISEASE_NAMES, type DiseaseDraft } from './diseaseModels';

/** Model inputs. Which models are shown is chosen in DiseaseModelPicker and saved separately. */
export function DiseaseModelSettings({ settings, catalog, loading, error, canManage, units, language,
  zone, now, open, onOpenChange, onSave, onRetry }: {
  settings: DiseaseSettings | null; catalog: DiseaseModelMetadata[]; loading: boolean; error: unknown;
  canManage: boolean; units: DisplayUnits; language: UserLanguage; zone: string; now: string;
  open: boolean; onOpenChange: (open: boolean) => void;
  onSave: (update: (settings: DiseaseSettings) => DiseaseSettings) => Promise<void>; onRetry: () => void;
}) {
  // Null while the form matches the saved settings.
  const [edited, setEdited] = useState<DiseaseDraft | null>(null);
  const [saving, setSaving] = useState(false), [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useUnsavedChanges(edited !== null);
  const pristine = settings && diseaseDraft(settings, catalog, units, zone);
  const draft = edited ?? pristine;
  const today = diseaseDate(now, zone), limits = diseaseDateLimits(today);
  const edit = (change: Partial<DiseaseDraft>) => {
    if (!draft) return;
    const next = { ...draft, ...change };
    setSaved(false); setSaveError(null);
    setEdited(JSON.stringify(next) === JSON.stringify(pristine) ? null : next);
  };
  const save = async () => {
    if (!edited || !canManage || saving) return;
    setSaving(true); setSaveError(null); setSaved(false);
    try {
      await onSave(current => buildDiseaseSettings(edited, current, catalog, today, zone,
        (date, timeZone) => new Date(zonedMidnight(date, timeZone)).toISOString()));
      if (mounted.current) { setEdited(null); setSaved(true); }
    } catch (cause) {
      if (mounted.current) setSaveError(cause);
    } finally { if (mounted.current) setSaving(false); }
  };
  const citrus = catalog.some(model => model.id === CITRUS_MODEL);
  return <details className="disease-settings station-form-card" open={open}
    onToggle={event => onOpenChange(event.currentTarget.open)}>
    <summary>{t('Disease model settings', language)}<span>{t(edited ? 'Unsaved changes' : 'Saved per station', language)}</span></summary>
    {loading && <p role="status">{t('Loading model settings…', language)}</p>}
    {error != null && <div className="alert error" role="alert"><span>{errorMessage(error, language)}</span>
      <button type="button" className="secondary-button" onClick={onRetry}>{t('Retry', language)}</button></div>}
    {settings && draft && <form noValidate onSubmit={event => { event.preventDefault(); void save(); }}>
      {!canManage && <p className="product-note">{t('Only station owners and administrators can change model settings.', language)}</p>}
      <fieldset disabled={!canManage || saving}>
        <div className="disease-settings-grid">
          <label className="field"><span>{t('Disease season start', language)}</span>
            <input type="date" value={draft.seasonStart} min={limits.min} max={limits.maxSeason}
              onChange={event => edit({ seasonStart: event.target.value })} />
            <small>{t('Uses the station’s local calendar. Citrus cumulative points require this date or a recorded spray date; other models can run without it.', language)}</small></label>
          <label className="field"><span>{t('Leaf wetness humidity threshold (%)', language)}</span>
            <input type="number" min="0.000001" max="100" step="any" value={draft.humidity}
              onChange={event => edit({ humidity: event.target.value })} /></label>
          <label className="field"><span>{t('Leaf wetness rain threshold', language)} ({draft.rainUnits === 'IMPERIAL' ? 'in' : 'mm'})</span>
            <input type="number" min="0.000001" step="any" value={draft.rain}
              onChange={event => edit({ rain: event.target.value })} /></label>
        </div>
        <details className="disease-parameters"><summary>{t('Model parameters', language)}</summary>
          <p className="product-note">{t('Leave a threshold blank to use the model default.', language)}</p>
          <div className="disease-settings-grid">{catalog.filter(model => model.defaultThreshold !== null).map(model => {
            const defaultValue = model.id === CITRUS_MODEL
              ? draft.infestation === 'heavy' ? 50 : draft.infestation === 'light' ? 150 : 100 : model.defaultThreshold;
            return <label className="field" key={model.id}><span>{t(DISEASE_NAMES[model.id] ?? model.name, language)} · {t('Threshold', language)}</span>
              <input type="number" min="0.000001" max="10000" step="any" value={draft.thresholds[model.id] ?? ''}
                placeholder={String(defaultValue)} onChange={event => edit({ thresholds: { ...draft.thresholds, [model.id]: event.target.value } })} /></label>;
          })}</div>
        </details>
        {citrus && <section className="disease-citrus-settings"><h4>{t('Citrus accumulation', language)}</h4>
          <p className="product-note">{t('Set a season start or recorded spray date to calculate citrus cumulative points.', language)}</p>
          <div className="disease-settings-grid">
            <label className="field"><span>{t('Citrus infestation level', language)}</span>
              <select value={draft.infestation} onChange={event => edit({ infestation: event.target.value as DiseaseDraft['infestation'] })}>
                <option value="heavy">{t('Heavy · 50 points', language)}</option>
                <option value="moderate">{t('Moderate · 100 points', language)}</option>
                <option value="light">{t('Light · 150 points', language)}</option>
              </select></label>
            <label className="field"><span>{t('Last recorded spray date', language)}</span>
              <input type="date" min={limits.min} max={limits.maxSpray} value={draft.lastSprayDate}
                onChange={event => edit({ lastSprayDate: event.target.value })} /></label>
          </div>
          <p className="product-note">{t('Only record an application that actually happened. Points restart on the following local day.', language)}</p>
        </section>}
        {canManage && <div className="disease-actions">
          <button className="primary-button" type="submit" disabled={saving || !edited}>{t(saving ? 'Saving…' : 'Save model settings', language)}</button>
          <button className="secondary-button" type="button" disabled={!edited}
            onClick={() => { setEdited(null); setSaveError(null); }}>{t('Discard changes', language)}</button>
        </div>}
      </fieldset>
      {saved && <p className="success-status" role="status"><SuccessCheck size={16} />{t('Disease model settings saved.', language)}</p>}
      {saveError != null && <p className="alert error" role="alert">{errorMessage(saveError, language)}</p>}
    </form>}
  </details>;
}
