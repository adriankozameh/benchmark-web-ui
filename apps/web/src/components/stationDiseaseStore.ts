import { BenchmarkApiError, type BenchmarkApi } from '@benchmark/api';
import type { DiseaseModelMetadata, DiseaseSettings, StationDiseaseResponse } from '@benchmark/domain';
import { normalizeSelection } from './diseaseModels.ts';

const MIN_REFRESH_MS = 30_000;
const DEFAULT_REFRESH_MS = 300_000;
const MAX_REFRESH_MS = 3_600_000;
const RETRY_BASE_MS = 10_000;
const RETRY_MAX_MS = 300_000;

type DiseaseApi = Pick<BenchmarkApi,
  'getStationDiseaseModels' | 'getStationDiseaseSettings' | 'getStationDiseases' | 'saveStationDiseaseSettings'>;

export type DiseaseWindow = { days: number; historyDays: number };

export type DiseaseState = {
  configuration: { catalog: DiseaseModelMetadata[]; settings: DiseaseSettings } | null;
  configurationLoading: boolean;
  configurationError: unknown;
  /** Last good results. They stay visible while newer ones load or a refresh fails. */
  results: { response: StationDiseaseResponse; historyDays: number } | null;
  loading: boolean;
  error: unknown;
  willRetry: boolean;
  /** Selection shown before the backend confirms it. */
  pendingSelection: { modelIds: string[] | null } | null;
  selectionError: unknown;
};

const INITIAL: DiseaseState = {
  configuration: null, configurationLoading: true, configurationError: null,
  results: null, loading: true, error: null, willRetry: false,
  pendingSelection: null, selectionError: null,
};

function isDenied(cause: unknown): cause is BenchmarkApiError {
  return cause instanceof BenchmarkApiError && (cause.status === 401 || cause.status === 403);
}

function isTransient(cause: unknown): boolean {
  return !(cause instanceof BenchmarkApiError) || cause.status >= 500 || cause.status === 408 || cause.status === 429;
}

/** Disease results and settings for one station. Framework-free so it can be tested without a DOM. */
export class StationDiseaseStore {
  private state = INITIAL;
  private readonly listeners = new Set<() => void>();
  private window: DiseaseWindow | null = null;
  private resultsRequest: AbortController | null = null;
  private configurationRequest: AbortController | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private failures = 0;
  private settingsVersion = 0;
  private selectionVersion = 0;
  private saves: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly api: DiseaseApi,
    private readonly organizationId: string,
    private readonly stationId: string,
    private readonly onUnauthorized: () => void,
  ) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  readonly getState = (): DiseaseState => this.state;

  start(window: DiseaseWindow): void {
    this.window = window;
    this.failures = 0;
    void this.loadResults();
  }

  /** Cancels result reads only. Queued saves still finish, so leaving right after a click keeps the change. */
  stop(): void {
    this.window = null;
    this.cancelResults();
  }

  cancelConfiguration(): void {
    this.configurationRequest?.abort();
  }

  readonly refresh = (): void => {
    this.failures = 0;
    void this.loadConfiguration();
    void this.loadResults();
  };

  async loadConfiguration(): Promise<void> {
    this.configurationRequest?.abort();
    const request = this.configurationRequest = new AbortController(), version = this.settingsVersion;
    this.patch({ configurationLoading: true, configurationError: null });
    try {
      const [catalog, settings] = await Promise.all([
        this.api.getStationDiseaseModels(this.organizationId, this.stationId, request.signal),
        this.api.getStationDiseaseSettings(this.organizationId, this.stationId, request.signal),
      ]);
      if (request.signal.aborted) return;
      // A save that overlapped this read is newer than what the read returned.
      const current = version === this.settingsVersion ? settings : this.state.configuration?.settings ?? settings;
      this.patch({ configuration: { catalog, settings: current }, configurationLoading: false });
    } catch (cause) {
      if (request.signal.aborted) return;
      if (isDenied(cause)) this.deny(cause);
      else this.patch({ configurationLoading: false, configurationError: cause });
    }
  }

  /** Shows the selection at once, then saves it. Pass null for all models. Resolves to false if the save failed. */
  readonly selectModels = async (modelIds: string[] | null): Promise<boolean> => {
    const configuration = this.state.configuration;
    if (!configuration) return false;
    const version = ++this.selectionVersion;
    this.patch({ pendingSelection: { modelIds: normalizeSelection(modelIds, configuration.catalog) }, selectionError: null });
    try {
      const saved = await this.enqueueSave(settings => {
        // Rapid clicks collapse into the latest choice.
        const pending = this.state.pendingSelection;
        return version === this.selectionVersion && pending ? { ...settings, modelIds: pending.modelIds } : null;
      });
      if (version !== this.selectionVersion) return true;
      this.patch({ pendingSelection: null });
      if (this.needsResults(saved)) { this.failures = 0; void this.loadResults(); }
      return true;
    } catch (cause) {
      // A newer choice replaced this one, so there is nothing to undo.
      if (version !== this.selectionVersion) return true;
      this.patch({ pendingSelection: null, selectionError: cause });
      this.reportUnauthorized(cause);
      return false;
    }
  };

  /** `update` receives the latest saved settings, so it cannot overwrite a model selection saved meanwhile. */
  readonly saveSettings = async (update: (settings: DiseaseSettings) => DiseaseSettings): Promise<void> => {
    try {
      await this.enqueueSave(update);
      this.failures = 0;
      void this.loadResults();
    } catch (cause) {
      this.reportUnauthorized(cause);
      throw cause;
    }
  };

  private enqueueSave(update: (settings: DiseaseSettings) => DiseaseSettings | null): Promise<DiseaseSettings> {
    // The endpoint replaces the whole document, so saves must never overlap.
    const save = this.saves.then(async () => {
      const configuration = this.state.configuration;
      if (!configuration) throw new Error('Model settings are unavailable. Refresh and try again.');
      const next = update(configuration.settings);
      if (!next) return configuration.settings;
      const saved = await this.api.saveStationDiseaseSettings(this.organizationId, this.stationId, next);
      this.settingsVersion++;
      if (this.state.configuration) this.patch({ configuration: { ...this.state.configuration, settings: saved } });
      return saved;
    });
    this.saves = save.catch(() => undefined);
    return save;
  }

  private needsResults(settings: DiseaseSettings): boolean {
    // No timer means polling is paused (every model was hidden) or a request is still running.
    if (settings.modelIds?.length === 0 || !this.state.results || this.state.error || !this.timer) return true;
    const loaded = new Set(this.state.results.response.results.map(result => result.model.id));
    const selected = settings.modelIds ?? this.state.configuration?.catalog.map(model => model.id) ?? [];
    return selected.some(id => !loaded.has(id));
  }

  private async loadResults(): Promise<void> {
    this.cancelResults();
    if (!this.window) return;
    if (this.state.configuration?.settings.modelIds?.length === 0) {
      this.patch({ loading: false, error: null, willRetry: false });
      return;
    }
    const { days, historyDays } = this.window;
    const request = this.resultsRequest = new AbortController();
    this.patch({ loading: true });
    try {
      const response = await this.api.getStationDiseases(this.organizationId, this.stationId,
        { days, historyDays, includeSeries: true, signal: request.signal });
      if (request.signal.aborted) return;
      this.failures = 0;
      this.patch({ results: { response, historyDays }, loading: false, error: null, willRetry: false });
      const remaining = Date.parse(response.expiresAt) - Date.now() + 100;
      this.schedule(Number.isFinite(remaining)
        ? Math.min(MAX_REFRESH_MS, Math.max(MIN_REFRESH_MS, remaining)) : DEFAULT_REFRESH_MS);
    } catch (cause) {
      if (request.signal.aborted) return;
      if (isDenied(cause)) { this.deny(cause); return; }
      const willRetry = isTransient(cause);
      this.patch({ loading: false, error: cause, willRetry });
      if (willRetry) this.schedule(Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** this.failures++));
    }
  }

  private schedule(delay: number): void {
    this.timer = setTimeout(() => { void this.loadResults(); }, delay);
  }

  private cancelResults(): void {
    this.resultsRequest?.abort();
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  /** Access was removed: drop everything already on screen. */
  private deny(cause: BenchmarkApiError): void {
    this.cancelResults();
    this.configurationRequest?.abort();
    this.patch({ configuration: null, configurationLoading: false, results: null, loading: false,
      error: cause, willRetry: false, pendingSelection: null });
    this.reportUnauthorized(cause);
  }

  private reportUnauthorized(cause: unknown): void {
    if (this.window && cause instanceof BenchmarkApiError && cause.status === 401) this.onUnauthorized();
  }

  private patch(change: Partial<DiseaseState>): void {
    this.state = { ...this.state, ...change };
    this.listeners.forEach(listener => listener());
  }
}
