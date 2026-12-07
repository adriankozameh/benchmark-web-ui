import type { UserLanguage } from '@benchmark/domain';
import { t } from '../language';
import { providerLabel } from './forecastProviders';

/** Each metric has its own ranked providers; the global provider filter cannot express this. */
export function GladiatorProviderLegend({ available, shown, colors, language }: {
  available: readonly string[]; shown: readonly string[]; colors: Record<string, string>; language: UserLanguage;
}) {
  return <div className="forecast-metric-providers" role="list" aria-label={t('Models shown per metric', language)}>
    {available.map(provider => {
      const visible = shown.includes(provider);
      return <span key={provider} role="listitem" data-provider={provider} data-visible={visible}
        className={visible ? undefined : 'muted-provider'}>
        <i style={{ background: visible ? colors[provider] : undefined }} aria-hidden="true" />
        {providerLabel(provider)}<span className="sr-only"> · {t(visible ? 'Shown on this chart' : 'Hidden on this chart', language)}</span>
      </span>;
    })}
  </div>;
}
