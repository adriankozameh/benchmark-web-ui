import { useEffect, useRef, useState } from 'react';
import type { DiseaseModelMetadata, DiseaseSettings, DisplayUnits, UserLanguage } from '@benchmark/domain';
import { errorMessage, t } from '../language';
import { zonedMidnight } from './forecastDaily';
import { SuccessCheck } from './motion/SuccessCheck';
import { buildDiseaseSettings, CITRUS_MODEL, diseaseDate, diseaseDateLimits, diseaseDraft,
  DISEASE_NAMES, type DiseaseDraft } from './diseaseModels';

export function DiseaseModelSettings({ settings, catalog, loading, error, canManage, units, language,
  zone, now, open, onOpenChange, onSave, onRetry }: {
  settings: DiseaseSettings | null; catalog: DiseaseModelMetadata[]; loading: boolean; error: unknown;
  canManage: boolean; units: DisplayUnits; language: UserLanguage; zone: string; now: string;
  open: boolean; onOpenChange: (open: boolean) => void;
  onSave: (settings: DiseaseSettings) => Promise<DiseaseSettings>; onRetry: () => void;
}) {
  const [draft, setDraft] = useState<DiseaseDraft | null>(null);
  const [saving, setSaving] = useState(false), [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  const dirty = useRef(false), mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (settings && !dirty.current) setDraft(diseaseDraft(settings, catalog, units, zone));
  }, [settings, catalog, units, zone]);
  const today = diseaseDate(now, zone), limits = diseaseDateLimits(today);
  const edit = (change: Partial<DiseaseDraft>) => {
    dirty.current = true; setSaved(false); setSaveError(null);
    setDraft(current => current ? { ...current, ...change } : current);
  };
  const toggleModel = (id: string, checked: boolean) => {
    if (!draft) return;
    const current = draft.allModels ? catalog.map(model => model.id) : draft.modelIds;
    edit({ allModels: false, modelIds: checked ? [...new Set([...current, id])] : current.filter(value => value !== id) });
  };
  const save = async () => {
    if (!settings || !draft || !canManage || saving) return;
    setSaving(true); setSaveError(null); setSaved(false);
    try {
      const payload = buildDiseaseSettings(draft, settings, catalog, today, zone,
        (date, timeZone) => new Date(zonedMidnight(date, timeZone)).toISOString());
      const result = await onSave(payload);
      if (mounted.current) {
        dirty.current = false;
        setDraft(diseaseDraft(result, catalog, units, zone)); setSaved(true);
      }
    } catch (cause) {
      if (mounted.current && !(cause instanceof DOMException && cause.name === 'AbortError')) setSaveError(cause);
    } finally { if (mounted.current) setSaving(false); }
  };
  const citrus = catalog.some(model => model.id === CITRUS_MODEL);
  return <details className="disease-settings station-form-card" open={open}
    onToggle={event => onOpenChange(event.currentTarget.open)}>
    <summary>{t('Disease model settings', language)}<span>{t('Saved per station', language)}</span></summary>
    {loading && <p role="status">{t('Loading model settings…', language)}</p>}
    {error != null && <div className="alert error" role="alert"><span>{errorMessage(error, language)}</span>
      <button type="button" className="secondary-button" onClick={onRetry}>{t('Retry', language)}</button></div>}
    {settings && draft && <form noValidate onSubmit={event => { event.preventDefault(); void save(); }}>
      {!canManage && <p className="product-note">{t('Only station owners and administrators can change model settings.', language)}</p>}
      <fieldset disabled={!canManage || saving || loading}>
        <legend className="disease-field-legend">{t('Models for this station', language)}</legend>
        <div className="disease-actions disease-model-selection-actions">
          <button type="button" className="secondary-button" onClick={() => edit({ allModels: true,
            modelIds: catalog.map(model => model.id) })}>{t('Show all', language)}</button>
          <button type="button" className="secondary-button" onClick={() => edit({ allModels: false,
            modelIds: [] })}>{t('Hide all', language)}</button>
        </div>
        <p className="product-note">{t('Save model settings to update the models shown for this station.', language)}</p>
        <label className="disease-check disease-all"><input type="checkbox" checked={draft.allModels}
          onChange={event => edit({ allModels: event.target.checked,
            modelIds: event.target.checked ? catalog.map(model => model.id) : [...draft.modelIds] })} />
          <span>{t('Use all available models', language)}<small>{t('Includes models added in the future.', language)}</small></span></label>
        <div className="disease-model-choices">{catalog.map(model => <label key={model.id} className="disease-check">
          <input type="checkbox" checked={draft.allModels || draft.modelIds.includes(model.id)}
            onChange={event => toggleModel(model.id, event.target.checked)} />
          <span>{t(DISEASE_NAMES[model.id] ?? model.name, language)}</span>
        </label>)}</div>
        <div className="disease-settings-grid">
          <label className="field"><span>{t('Disease season start', language)}</span>
            <input type="date" value={draft.seasonStart} min={limits.min} max={limits.maxSeason}
              onChange={event => edit({ seasonStart: event.target.value })} />
            <small>{t('Optional. Uses the station’s local calendar.', language)}</small></label>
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
          <button className="primary-button" type="submit" disabled={saving}>{t(saving ? 'Saving…' : 'Save model settings', language)}</button>
          <button className="secondary-button" type="button" onClick={() => {
            dirty.current = false; setDraft(diseaseDraft(settings, catalog, units, zone)); setSaveError(null); setSaved(false);
          }}>{t('Discard changes', language)}</button>
        </div>}
      </fieldset>
      {saved && <p className="success-status" role="status"><SuccessCheck size={16} />{t('Disease model settings saved.', language)}</p>}
      {saveError != null && <p className="alert error" role="alert">{errorMessage(saveError, language)}</p>}
    </form>}
  </details>;
}
