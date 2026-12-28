import { useCallback, useEffect, useRef, useState } from 'react';
import { BenchmarkApi, BenchmarkApiError } from '@benchmark/api';
import type { DiseaseModelMetadata, DiseaseSettings, StationDiseaseResponse } from '@benchmark/domain';
import { diseaseQueryKey } from './diseaseModels';

type Snapshot = { key: string; response: StationDiseaseResponse };
type Configuration = { catalog: DiseaseModelMetadata[]; settings: DiseaseSettings };

/** Keep station snapshots isolated and only request the large series payload for expanded models. */
export function useStationDiseases({ api, organizationId, stationId, stationVersion, days, historyDays,
  expandedModelId, refreshKey, onUnauthorized }: {
  api: BenchmarkApi; organizationId: string; stationId: string; stationVersion: string;
  days: number; historyDays: number; expandedModelId: string | null; refreshKey: number;
  onUnauthorized: () => void;
}) {
  const [revision, setRevision] = useState(0);
  const [detailsRevision, setDetailsRevision] = useState(0);
  const key = JSON.stringify([diseaseQueryKey(organizationId, stationId, stationVersion, days, historyDays), refreshKey, revision]);
  const [configuration, setConfiguration] = useState<Configuration | null>(null);
  const [configurationError, setConfigurationError] = useState<unknown>(null);
  const [configurationLoading, setConfigurationLoading] = useState(true);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [details, setDetails] = useState<Snapshot | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [detailsError, setDetailsError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const accessEpoch = useRef(0);
  const controllers = useRef(new Set<AbortController>());
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      accessEpoch.current++;
      for (const controller of controllers.current) controller.abort();
      controllers.current.clear();
    };
  }, []);

  const handleDenied = useCallback((cause: unknown) => {
    if (!(cause instanceof BenchmarkApiError) || ![401, 403].includes(cause.status)) return;
    accessEpoch.current++;
    for (const controller of controllers.current) controller.abort();
    controllers.current.clear();
    setSnapshot(null); setDetails(null); setConfiguration(null);
    setError(cause);
    setLoading(false); setDetailsLoading(false); setConfigurationLoading(false);
    if (cause.status === 401) onUnauthorized();
  }, [onUnauthorized]);

  useEffect(() => {
    const controller = new AbortController(), epoch = accessEpoch.current;
    controllers.current.add(controller);
    setConfigurationLoading(true); setConfigurationError(null);
    void Promise.all([
      api.getStationDiseaseModels(organizationId, stationId, controller.signal),
      api.getStationDiseaseSettings(organizationId, stationId, controller.signal),
    ]).then(([catalog, settings]) => {
      if (!controller.signal.aborted && epoch === accessEpoch.current) setConfiguration({ catalog, settings });
    }).catch((cause: unknown) => {
      if (controller.signal.aborted || epoch !== accessEpoch.current) return;
      handleDenied(cause); setConfigurationError(cause);
    }).finally(() => {
      controllers.current.delete(controller);
      if (!controller.signal.aborted && epoch === accessEpoch.current) setConfigurationLoading(false);
    });
    return () => { controller.abort(); controllers.current.delete(controller); };
  }, [api, organizationId, stationId, stationVersion, refreshKey, revision, handleDenied]);

  useEffect(() => {
    const controller = new AbortController(), epoch = accessEpoch.current;
    controllers.current.add(controller);
    let timer: ReturnType<typeof setTimeout> | undefined;
    setSnapshot(null); setDetails(null); setError(null); setDetailsError(null);
    const load = async () => {
      setLoading(true);
      try {
        const response = await api.getStationDiseases(organizationId, stationId,
          { days, historyDays, includeSeries: false, signal: controller.signal });
        if (controller.signal.aborted || epoch !== accessEpoch.current) return;
        setSnapshot({ key, response });
        const expiry = Date.parse(response.expiresAt);
        const delay = Number.isFinite(expiry) ? Math.max(1_000, expiry - Date.now() + 100) : 300_000;
        timer = setTimeout(() => { void load(); }, delay);
      } catch (cause) {
        if (controller.signal.aborted || epoch !== accessEpoch.current) return;
        setSnapshot(null); setDetails(null); handleDenied(cause); setError(cause);
      } finally {
        if (!controller.signal.aborted && epoch === accessEpoch.current) setLoading(false);
      }
    };
    void load();
    return () => {
      controller.abort(); controllers.current.delete(controller);
      if (timer) clearTimeout(timer);
    };
  }, [api, organizationId, stationId, days, historyDays, key, handleDenied]);

  const response = snapshot?.key === key ? snapshot.response : null;
  const generatedAt = response?.generatedAt;
  useEffect(() => {
    if (!expandedModelId || !generatedAt || (details?.key === key && details.response.generatedAt === generatedAt)) return;
    const controller = new AbortController(), epoch = accessEpoch.current;
    controllers.current.add(controller);
    setDetailsLoading(true); setDetailsError(null);
    void api.getStationDiseases(organizationId, stationId,
      { days, historyDays, includeSeries: true, signal: controller.signal }).then(full => {
      if (controller.signal.aborted || epoch !== accessEpoch.current) return;
      setDetails({ key, response: full });
      setSnapshot(current => current?.key === key && Date.parse(current.response.generatedAt) > Date.parse(full.generatedAt)
        ? current : { key, response: full });
    }).catch((cause: unknown) => {
      if (controller.signal.aborted || epoch !== accessEpoch.current) return;
      handleDenied(cause); setDetailsError(cause);
    }).finally(() => {
      controllers.current.delete(controller);
      if (!controller.signal.aborted && epoch === accessEpoch.current) setDetailsLoading(false);
    });
    return () => { controller.abort(); controllers.current.delete(controller); };
    // A single full response covers every model; changing the expanded model reuses it.
  }, [api, organizationId, stationId, days, historyDays, expandedModelId, generatedAt, key, detailsRevision, handleDenied]);

  const saveSettings = useCallback(async (settings: DiseaseSettings): Promise<DiseaseSettings> => {
    const controller = new AbortController(), epoch = accessEpoch.current;
    controllers.current.add(controller);
    try {
      const saved = await api.saveStationDiseaseSettings(organizationId, stationId, settings, controller.signal);
      if (!mounted.current || controller.signal.aborted || epoch !== accessEpoch.current) throw new DOMException('Aborted', 'AbortError');
      setConfiguration(current => current ? { ...current, settings: saved } : current);
      setSnapshot(null); setDetails(null); setRevision(value => value + 1);
      return saved;
    } catch (cause) {
      if (mounted.current && !controller.signal.aborted && epoch === accessEpoch.current) handleDenied(cause);
      throw cause;
    } finally { controllers.current.delete(controller); }
  }, [api, organizationId, stationId, handleDenied]);

  return { configuration, configurationError, configurationLoading, response,
    fullResponse: details?.key === key && details.response.generatedAt === generatedAt ? details.response : null,
    error, detailsError, loading, detailsLoading, saveSettings,
    refresh: () => setRevision(value => value + 1), retryDetails: () => setDetailsRevision(value => value + 1) };
}
