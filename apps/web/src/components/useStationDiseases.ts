import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { BenchmarkApi } from '@benchmark/api';
import { StationDiseaseStore } from './stationDiseaseStore';

/** Binds a station's disease store to React. A moved or edited station (new version) starts clean. */
export function useStationDiseases({ api, organizationId, stationId, stationVersion, days, historyDays,
  refreshKey, onUnauthorized }: {
  api: BenchmarkApi; organizationId: string; stationId: string; stationVersion: string;
  days: number; historyDays: number; refreshKey: number; onUnauthorized: () => void;
}) {
  const store = useMemo(() => new StationDiseaseStore(api, organizationId, stationId, onUnauthorized),
    [api, organizationId, stationId, stationVersion, onUnauthorized]);
  const state = useSyncExternalStore(store.subscribe, store.getState);

  useEffect(() => {
    store.start({ days, historyDays });
    return () => store.stop();
  }, [store, days, historyDays, refreshKey]);
  useEffect(() => {
    void store.loadConfiguration();
    return () => store.cancelConfiguration();
  }, [store, refreshKey]);

  return { ...state, refresh: store.refresh, selectModels: store.selectModels, saveSettings: store.saveSettings,
    selection: state.pendingSelection ? state.pendingSelection.modelIds : state.configuration?.settings.modelIds ?? null };
}
