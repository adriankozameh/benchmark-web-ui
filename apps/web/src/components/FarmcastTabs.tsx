import type { KeyboardEvent } from 'react';
import type { UserLanguage } from '@benchmark/domain';
import { t } from '../language';

export type FarmcastTab = 'diseases' | 'growing';

const TABS: Array<{ id: FarmcastTab; label: string }> = [
  { id: 'diseases', label: 'Diseases' },
  { id: 'growing', label: 'Growing conditions' },
];

/** Both panels stay mounted, so switching tabs keeps form edits and loaded data. */
export function farmcastPanelProps(id: FarmcastTab, active: FarmcastTab) {
  return { id: `farmcast-panel-${id}`, role: 'tabpanel', 'aria-labelledby': `farmcast-tab-${id}`, hidden: id !== active };
}

export function FarmcastTabs({ tab, onChange, language }: {
  tab: FarmcastTab; onChange: (tab: FarmcastTab) => void; language: UserLanguage;
}) {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const step = event.key === 'ArrowRight' ? 1 : -1;
    const next = TABS[(TABS.findIndex(item => item.id === tab) + step + TABS.length) % TABS.length].id;
    onChange(next);
    document.getElementById(`farmcast-tab-${next}`)?.focus();
  };
  return <div className="farmcast-tabs" role="tablist" aria-label="Farmcast" onKeyDown={onKeyDown}>
    {TABS.map(({ id, label }) => <button key={id} type="button" role="tab" id={`farmcast-tab-${id}`}
      aria-selected={id === tab} aria-controls={`farmcast-panel-${id}`} tabIndex={id === tab ? 0 : -1}
      onClick={() => onChange(id)}>{t(label, language)}</button>)}
  </div>;
}
