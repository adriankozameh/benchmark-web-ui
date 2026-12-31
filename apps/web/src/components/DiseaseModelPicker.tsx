import type { DiseaseModelMetadata, UserLanguage } from '@benchmark/domain';
import { errorMessage, t } from '../language';
import { DISEASE_NAMES, isModelSelected } from './diseaseModels';

/** Chooses which models appear on the page. Every change is applied and saved immediately. */
export function DiseaseModelPicker({ catalog, selection, saving, error, canManage, language, powderyMildew, onSelect }: {
  catalog: DiseaseModelMetadata[]; selection: string[] | null; saving: boolean; error: unknown;
  canManage: boolean; language: UserLanguage; powderyMildew: boolean;
  onSelect: (modelIds: string[] | null, powderyMildew: boolean) => void;
}) {
  const selected = catalog.map(model => model.id).filter(id => isModelSelected(id, selection));
  const toggle = (id: string) => onSelect(
    selected.includes(id) ? selected.filter(item => item !== id) : [...selected, id], powderyMildew);
  return <fieldset className="disease-picker" disabled={!canManage}>
    <legend>{t('Models shown', language)}</legend>
    <div className="disease-picker-row">
      <button type="button" className="secondary-button" disabled={selection === null && powderyMildew}
        onClick={() => onSelect(null, true)}>{t('Show all', language)}</button>
      <button type="button" className="secondary-button" disabled={selected.length === 0 && !powderyMildew}
        onClick={() => onSelect([], false)}>{t('Hide all', language)}</button>
      {catalog.map(model => <label key={model.id} className="disease-chip">
        <input type="checkbox" checked={selected.includes(model.id)} onChange={() => toggle(model.id)} />
        <span>{t(DISEASE_NAMES[model.id] ?? model.name, language)}</span>
      </label>)}
      <label className="disease-chip">
        <input type="checkbox" checked={powderyMildew} onChange={() => onSelect(selection, !powderyMildew)} />
        <span>{t('Powdery mildew index', language)}</span>
      </label>
    </div>
    <p className="product-note" role="status">{t(!canManage ? 'Only station owners and administrators can change the models shown.'
      : saving ? 'Saving…' : 'Changes are saved for this station.', language)}</p>
    {error != null && <p className="alert error" role="alert">{t('The selection could not be saved.', language)} {errorMessage(error, language)}</p>}
  </fieldset>;
}
