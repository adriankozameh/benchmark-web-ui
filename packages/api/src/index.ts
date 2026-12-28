import type { ExplorerManifest, ExplorerStation, ExplorerDetails } from './station-explorer';
export type { ExplorerManifest, ExplorerStation, ExplorerDetails } from './station-explorer';
import type {
  HardwareChatRequest,
  AdminOrganization,
  CreateAdminOrganizationInput,
  AdminSubscription,
  AdminEntitlements,
  PageResponse,
  SubscriptionGrantInput,
  ApiErrorPayload,
  BillingSummary,
  BillingSelection,
  BillingInterval,
  BillingQuote,
  BillingChangeResult,
  Plan,
  CurrentConditions,
  GladiatorMetric,
  GladiatorHorizon,
  GladiatorWindow,
  GladiatorResponse,
  ForecastProductsResponse,
  ForecastProduct,
  ForecastProductSources,
  FarmcastSettings,
  DiseaseModelMetadata,
  DiseaseSettings,
  StationDiseaseResponse,
  ProviderConnectionResult,
  ObservationBackfillResponse,
  NoaaObservationStatus,
  DailyStationObservations,
  OrganizationInvitation,
  OrganizationMember,
  CreatedOrganizationInvitation,
  CreateStationInput,
  CurrentUser,
  CreateDataProviderInput,
  DataProvider,
  ProviderDeletionPreview,
  UpdateDataProviderInput,
  UpdateStationInput,
  UserSettings,
  Site,
  CreateSiteInput,
  StationTimeSeries,
  WeatherStation,
} from '@benchmark/domain';

export class BenchmarkApiError extends Error {
  readonly status: number;
  readonly payload: ApiErrorPayload | null;

  constructor(status: number, message: string, payload: ApiErrorPayload | null) {
    super(message);
    this.name = 'BenchmarkApiError';
    this.status = status;
    this.payload = payload;
  }
}

type AccessTokenProvider = () => Promise<string | null>;

type RequestOptions = {
  idempotencyKey?: string;
  signal?: AbortSignal;
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  expectNoContent?: boolean;
  responseType?: 'blob';
  cache?: RequestCache;
};

export class BenchmarkApi {
  private readonly forecastResponses = new Map<string, { data: ForecastProductsResponse; checkedAt: number }>();
  private readonly forecastRequests = new Map<string, Promise<ForecastProductsResponse>>();
  private forecastCacheRevision = 0;

  clearForecastCache(): void {
    this.forecastCacheRevision++;
    this.forecastResponses.clear();
    this.forecastRequests.clear();
  }

  private forecastKey(organizationId: string, stationId: string, days: number, product: string, stationVersion: string): string {
    return JSON.stringify([organizationId, stationId, days, product, stationVersion]);
  }

  getCachedForecastProducts(organizationId: string, stationId: string, days: number,
    product: ForecastProduct, stationVersion = ''): ForecastProductsResponse | null {
    const key = this.forecastKey(organizationId, stationId, days, product, stationVersion);
    const entry = this.forecastResponses.get(key);
    if (!entry) return null;
    if (Date.parse(entry.data.expiresAt ?? '') <= Date.now() || !entry.data.expiresAt) {
      this.forecastResponses.delete(key);
      return null;
    }
    return entry.data;
  }

  constructor(
    private readonly baseUrl: string,
    private readonly getAccessToken: AccessTokenProvider,
  ) {}

  private async request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const accessToken = await this.getAccessToken();
    if (!accessToken) throw new BenchmarkApiError(401, 'You are not signed in.', null);

    const headers = new Headers({
      Accept: options.responseType === 'blob' ? 'text/csv' : 'application/json',
      Authorization: `Bearer ${accessToken}`,
    });

    if (options.body !== undefined) headers.set('Content-Type', 'application/json');
    if (options.idempotencyKey) headers.set('Idempotency-Key', options.idempotencyKey);

    const response = await fetch(`${this.baseUrl}${path}`, {
      signal: options.signal,
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      ...(options.cache ? { cache: options.cache } : {}),
    });

    if (!response.ok) {
      let payload: ApiErrorPayload | null = null;
      try {
        payload = (await response.json()) as ApiErrorPayload;
      } catch {
        // Keep HTTP status/statusText as fallback context.
      }
      const message = payload?.message || payload?.error || `${response.status} ${response.statusText}`;
      throw new BenchmarkApiError(response.status, message, payload);
    }

    if (options.expectNoContent || response.status === 204) return undefined as T;
    if (options.responseType === 'blob') return (await response.blob()) as T;
    return (await response.json()) as T;
  }

  getExplorerManifest(org: string): Promise<ExplorerManifest> {
    return this.request(`/api/v1/organizations/${encodeURIComponent(org)}/station-explorer/catalog`);
  }
  getExplorerCatalog(org: string, filename: string): Promise<ExplorerStation[]> {
    return this.request(`/api/v1/organizations/${encodeURIComponent(org)}/station-explorer/catalog/${encodeURIComponent(filename)}`);
  }
  getExplorerDetails(org: string, id: string, version: string): Promise<ExplorerDetails> {
    return this.request(`/api/v1/organizations/${encodeURIComponent(org)}/station-explorer/stations/${encodeURIComponent(id)}?version=${encodeURIComponent(version)}`);
  }
  downloadExplorerCsv(org: string, id: string, params: { version: string; startDate: string; endDate: string; vars: string; unitSystem: string }, signal?: AbortSignal): Promise<Blob> {
    return this.request(`/api/v1/organizations/${encodeURIComponent(org)}/station-explorer/stations/${encodeURIComponent(id)}/daily.csv?${new URLSearchParams(params)}`,
      { responseType: 'blob', signal });
  }

  getMe(): Promise<CurrentUser> {
    return this.request('/api/v1/me');
  }

  askHardwareAssistant(organizationId: string, input: HardwareChatRequest,
    signal?: AbortSignal): Promise<{ message: string }> {
    return this.request(`/api/v1/organizations/${encodeURIComponent(organizationId)}/hardware-assistant/messages`, {
      method: 'POST', body: input, signal,
    });
  }

  getBilling(organizationId: string, signal?: AbortSignal): Promise<BillingSummary> {
    return this.request(`/api/v1/organizations/${encodeURIComponent(organizationId)}/billing`, { signal });
  }
  startSubscription(organizationId: string, plan: Exclude<Plan, 'FREE'>, interval: BillingInterval,
    idempotencyKey: string): Promise<{ sessionId: string; url: string }> {
    return this.request(`/api/v1/organizations/${encodeURIComponent(organizationId)}/billing/checkout-session`, {
      method: 'POST', idempotencyKey,
      body: { plan, interval },
    });
  }
  quoteBillingChange(organizationId: string, selection: BillingSelection): Promise<BillingQuote> {
    return this.request(`/api/v1/organizations/${encodeURIComponent(organizationId)}/billing/quote`, { method: 'POST', body: selection });
  }
  /** acceptedTerms records the customer's agreement to the amount due now and the renewal amounts. */
  applyBillingQuote(organizationId: string, quoteId: string, acceptedTerms: boolean, idempotencyKey: string): Promise<BillingChangeResult> {
    return this.request(`/api/v1/organizations/${encodeURIComponent(organizationId)}/billing/changes`, {
      method: 'POST', body: { quoteId, acceptedTerms }, idempotencyKey,
    });
  }
  cancelUnpaidAnnualChange(organizationId: string): Promise<void> {
    return this.request(`/api/v1/organizations/${encodeURIComponent(organizationId)}/billing/annual-change`, {
      method: 'DELETE', expectNoContent: true,
    });
  }
  openBillingPortal(organizationId: string): Promise<{ url: string }> {
    return this.request(`/api/v1/organizations/${encodeURIComponent(organizationId)}/billing/portal-session`, { method: 'POST' });
  }

  listMembers(organizationId: string, signal?: AbortSignal): Promise<OrganizationMember[]> {
    return this.request(`/api/v1/organizations/${encodeURIComponent(organizationId)}/members`, { signal });
  }

  updateMemberRole(organizationId: string, userId: string, role: 'ADMIN' | 'MEMBER'): Promise<OrganizationMember> {
    return this.request(`/api/v1/organizations/${encodeURIComponent(organizationId)}/members/${encodeURIComponent(userId)}`,
      { method: 'PUT', body: { role } });
  }

  removeMember(organizationId: string, userId: string, signal?: AbortSignal): Promise<void> {
    return this.request(`/api/v1/organizations/${encodeURIComponent(organizationId)}/members/${encodeURIComponent(userId)}`,
      { method: 'DELETE', expectNoContent: true, signal });
  }

  listInvitations(organizationId: string, signal?: AbortSignal): Promise<OrganizationInvitation[]> {
    return this.request(`/api/v1/organizations/${encodeURIComponent(organizationId)}/invitations`, { signal });
  }

  inviteUser(organizationId: string, email: string, role: 'MEMBER' | 'ADMIN'): Promise<CreatedOrganizationInvitation> {
    return this.request(`/api/v1/organizations/${encodeURIComponent(organizationId)}/invitations`,
      { method: 'POST', body: { email, role } });
  }

  resendInvitation(organizationId: string, invitationId: string): Promise<CreatedOrganizationInvitation> {
    return this.request(`/api/v1/organizations/${encodeURIComponent(organizationId)}` +
      `/invitations/${encodeURIComponent(invitationId)}/resend`, { method: 'POST' });
  }

  revokeInvitation(organizationId: string, invitationId: string): Promise<void> {
    return this.request(`/api/v1/organizations/${encodeURIComponent(organizationId)}` +
      `/invitations/${encodeURIComponent(invitationId)}`, { method: 'DELETE', expectNoContent: true });
  }

  acceptInvitation(token: string): Promise<unknown> {
    return this.request('/api/v1/invitations/accept', { method: 'POST', body: { token } });
  }

  getUserSettings(): Promise<UserSettings> {
    return this.request('/api/v1/me/settings');
  }

  listAdminOrganizations(page = 0, size = 25, signal?: AbortSignal): Promise<PageResponse<AdminOrganization>> {
    return this.request(`/api/v1/admin/organizations?${new URLSearchParams({ page: String(page), size: String(size) })}`, { signal });
  }

  createAdminOrganization(input: CreateAdminOrganizationInput): Promise<AdminOrganization> {
    return this.request('/api/v1/admin/organizations', { method: 'POST', body: { name: input.name, type: input.type } });
  }

  transferOrganizationOwnership(organizationId: string, newOwnerUserId: string): Promise<OrganizationMember> {
    return this.request(`/api/v1/organizations/${encodeURIComponent(organizationId)}/ownership-transfer`, {
      method: 'POST', body: { newOwnerUserId },
    });
  }

  getAdminSubscription(organizationId: string, signal?: AbortSignal): Promise<AdminSubscription> {
    return this.request(`/api/v1/admin/organizations/${encodeURIComponent(organizationId)}/subscription`, { signal });
  }

  getAdminEntitlements(organizationId: string, signal?: AbortSignal): Promise<AdminEntitlements> {
    return this.request(`/api/v1/admin/organizations/${encodeURIComponent(organizationId)}/entitlements`, { signal });
  }

  async saveSubscriptionGrant(organizationId: string, grant: SubscriptionGrantInput): Promise<AdminSubscription> {
    const result = await this.request<AdminSubscription>(`/api/v1/admin/organizations/${encodeURIComponent(organizationId)}/subscription`, {
      method: 'PUT', body: grant,
    });
    this.clearForecastCache();
    return result;
  }

  async revokeSubscriptionGrant(organizationId: string): Promise<AdminSubscription> {
    const result = await this.request<AdminSubscription>(`/api/v1/admin/organizations/${encodeURIComponent(organizationId)}/subscription/override`, {
      method: 'DELETE',
    });
    this.clearForecastCache();
    return result;
  }

  updateUserSettings(metadata: Partial<Pick<UserSettings['metadata'], 'language' | 'units'>>): Promise<UserSettings> {
    return this.request('/api/v1/me/settings', { method: 'PATCH', body: { metadata } });
  }

  listSites(organizationId: string, signal?: AbortSignal): Promise<Site[]> {
    return this.request(`/api/v1/organizations/${encodeURIComponent(organizationId)}/sites`, { signal });
  }

  createSite(organizationId: string, input: CreateSiteInput): Promise<Site> {
    return this.request(`/api/v1/organizations/${encodeURIComponent(organizationId)}/sites`, {
      method: 'POST', body: { name: input.name },
    });
  }

  renameSite(organizationId: string, siteId: string, name: string): Promise<Site> {
    return this.request(`/api/v1/organizations/${encodeURIComponent(organizationId)}/sites/${encodeURIComponent(siteId)}`, {
      method: 'PATCH', body: { name },
    });
  }

  deleteSite(organizationId: string, siteId: string): Promise<void> {
    return this.request(`/api/v1/organizations/${encodeURIComponent(organizationId)}/sites/${encodeURIComponent(siteId)}`, {
      method: 'DELETE', expectNoContent: true,
    });
  }

  listStations(organizationId: string): Promise<WeatherStation[]> {
    return this.request(`/api/v1/organizations/${organizationId}/stations`);
  }

  async saveForecastSettings(organizationId: string, stationId: string, settings: FarmcastSettings): Promise<FarmcastSettings> {
    const result = await this.request<FarmcastSettings>(`/api/v1/organizations/${encodeURIComponent(organizationId)}/stations/${encodeURIComponent(stationId)}/forecast-settings`, {
      method: 'PUT', body: settings,
    });
    this.clearForecastCache();
    return result;
  }

  getCurrentConditions(organizationId: string, stationId: string, signal?: AbortSignal): Promise<CurrentConditions> {
    return this.request(`/api/v1/organizations/${organizationId}/stations/${stationId}/current-conditions`, { signal });
  }

  getStationDiseaseModels(organizationId: string, stationId: string, signal?: AbortSignal): Promise<DiseaseModelMetadata[]> {
    return this.request(`${this.diseasePath(organizationId, stationId)}/models`, { signal });
  }

  getStationDiseaseSettings(organizationId: string, stationId: string, signal?: AbortSignal): Promise<DiseaseSettings> {
    return this.request(`${this.diseasePath(organizationId, stationId)}/settings`, { signal });
  }

  saveStationDiseaseSettings(organizationId: string, stationId: string, settings: DiseaseSettings,
    signal?: AbortSignal): Promise<DiseaseSettings> {
    return this.request(`${this.diseasePath(organizationId, stationId)}/settings`, {
      method: 'PUT', body: settings, signal,
    });
  }

  async getStationDiseases(organizationId: string, stationId: string, options: {
    days?: number; historyDays?: number; includeSeries?: boolean; signal?: AbortSignal;
  } = {}): Promise<StationDiseaseResponse> {
    const { days = 7, historyDays = 30, includeSeries = false, signal } = options;
    if (!Number.isInteger(days) || days < 1 || days > 15 || !Number.isInteger(historyDays) || historyDays < 7 || historyDays > 366) {
      throw new Error('Choose 1–15 forecast days and 7–366 history days.');
    }
    const query = new URLSearchParams({ days: String(days), historyDays: String(historyDays), includeSeries: String(includeSeries) });
    const result = await this.request<StationDiseaseResponse>(`${this.diseasePath(organizationId, stationId)}?${query}`, { signal });
    if (result.organizationId !== organizationId || result.stationId !== stationId) {
      throw new Error('The disease response does not match the selected station.');
    }
    return result;
  }

  private diseasePath(organizationId: string, stationId: string): string {
    return `/api/v1/organizations/${encodeURIComponent(organizationId)}/stations/${encodeURIComponent(stationId)}/diseases`;
  }

  getForecastProducts(organizationId: string, stationId: string, days: number,
    product: ForecastProduct, stationVersion = '', refresh = false): Promise<ForecastProductsResponse> {
    const key = this.forecastKey(organizationId, stationId, days, product, stationVersion);
    const cached = this.getCachedForecastProducts(organizationId, stationId, days, product, stationVersion);
    const entry = this.forecastResponses.get(key);
    // Brief reuse avoids repeat navigation requests; revalidate against the shared server cache
    // after a minute so an ingestion completing mid-hour becomes visible.
    const maxAge = cached?.notices.includes('ENRICHMENT_PENDING') ? 5_000 : 60_000;
    if (!refresh && cached && entry && Date.now() - entry.checkedAt < maxAge) return Promise.resolve(cached);
    const pending = this.forecastRequests.get(key);
    if (pending) return pending;
    const revision = this.forecastCacheRevision;
    const path = `/api/v1/organizations/${encodeURIComponent(organizationId)}` +
      `/stations/${encodeURIComponent(stationId)}/timeseries/forecast/products`;
    const request = this.request<ForecastProductsResponse>(`${path}?${new URLSearchParams({ days: String(days), product })}`)
      .then(data => {
        const previous = this.forecastResponses.get(key)?.data;
        const response = previous?.cacheVersion && previous.cacheVersion === data.cacheVersion ? previous : data;
        if (revision === this.forecastCacheRevision) {
          this.forecastResponses.delete(key);
          this.forecastResponses.set(key, { data: response, checkedAt: Date.now() });
          while (this.forecastResponses.size > 24) this.forecastResponses.delete(this.forecastResponses.keys().next().value!);
        }
        return response;
      }).catch(error => {
        if (error instanceof BenchmarkApiError && (error.status === 401 || error.status === 403)) this.clearForecastCache();
        throw error;
      }).finally(() => { if (this.forecastRequests.get(key) === request) this.forecastRequests.delete(key); });
    this.forecastRequests.set(key, request);
    return request;
  }

  getForecastProductSources(organizationId: string, stationId: string, days: number,
    product: ForecastProduct, signal?: AbortSignal): Promise<ForecastProductSources> {
    const path = `/api/v1/organizations/${encodeURIComponent(organizationId)}` +
      `/stations/${encodeURIComponent(stationId)}/timeseries/forecast/products/sources`;
    return this.request(`${path}?${new URLSearchParams({ days: String(days), product })}`, { signal });
  }

  getStationForecast(
    organizationId: string,
    stationId: string,
    from: string,
    to: string,
    signal?: AbortSignal,
  ): Promise<StationTimeSeries> {
    const path = `/api/v1/organizations/${encodeURIComponent(organizationId)}` +
      `/stations/${encodeURIComponent(stationId)}/timeseries/forecast`;
    const params = new URLSearchParams({ from, to });
    return this.request(`${path}?${params}`, { signal });
  }

  getGladiator(organizationId: string, stationId: string, metric: GladiatorMetric,
    hoursFrom0Time: GladiatorHorizon, days: GladiatorWindow, signal?: AbortSignal): Promise<GladiatorResponse> {
    const path = `/api/v1/organizations/${encodeURIComponent(organizationId)}` +
      `/stations/${encodeURIComponent(stationId)}/gladiator`;
    const params = new URLSearchParams({ metric, hoursFrom0Time: String(hoursFrom0Time), days: String(days) });
    return this.request(`${path}?${params}`, { signal, cache: 'no-store' });
  }

  getStationObservations(
    organizationId: string,
    stationId: string,
    from: string,
    to: string,
  ): Promise<StationTimeSeries> {
    const path = `/api/v1/organizations/${encodeURIComponent(organizationId)}` +
      `/stations/${encodeURIComponent(stationId)}/timeseries/observations`;
    return this.request(`${path}?${new URLSearchParams({ from, to })}`);
  }

  getDailyStationObservations(
    organizationId: string,
    stationId: string,
    from: string,
    to: string,
  ): Promise<DailyStationObservations> {
    const path = `/api/v1/organizations/${encodeURIComponent(organizationId)}` +
      `/stations/${encodeURIComponent(stationId)}/timeseries/observations/daily`;
    return this.request(`${path}?${new URLSearchParams({ from, to })}`);
  }

  getNoaaObservationStatus(
    organizationId: string,
    stationId: string,
    signal?: AbortSignal,
  ): Promise<NoaaObservationStatus> {
    const path = `/api/v1/organizations/${encodeURIComponent(organizationId)}` +
      `/stations/${encodeURIComponent(stationId)}/timeseries/observations/noaa-status`;
    return this.request(path, { signal });
  }

  requestObservationBackfill(
    organizationId: string,
    stationId: string,
    from: string,
    to: string,
  ): Promise<ObservationBackfillResponse> {
    return this.request(
      `/api/v1/organizations/${encodeURIComponent(organizationId)}` +
      `/stations/${encodeURIComponent(stationId)}/observations/backfill`,
      { method: 'POST', body: { from, to } },
    );
  }

  testDataProvider(organizationId: string, dataProviderId: string): Promise<ProviderConnectionResult> {
    return this.request(`/api/v1/organizations/${encodeURIComponent(organizationId)}` +
      `/data-providers/${encodeURIComponent(dataProviderId)}/test-connection`, { method: 'POST' });
  }

  createStation(organizationId: string, input: CreateStationInput): Promise<WeatherStation> {
    return this.request(`/api/v1/organizations/${organizationId}/stations`, {
      method: 'POST',
      body: input,
    });
  }

  deleteStation(organizationId: string, stationId: string): Promise<void> {
    return this.request(`/api/v1/organizations/${encodeURIComponent(organizationId)}/stations/${encodeURIComponent(stationId)}`, {
      method: 'DELETE', expectNoContent: true,
    });
  }

  updateStation(organizationId: string, stationId: string, input: UpdateStationInput): Promise<WeatherStation> {
    return this.request(`/api/v1/organizations/${encodeURIComponent(organizationId)}/stations/${encodeURIComponent(stationId)}`, {
      method: 'PATCH', body: input,
    });
  }

  listDataProviders(organizationId: string): Promise<DataProvider[]> {
    return this.request(`/api/v1/organizations/${encodeURIComponent(organizationId)}/data-providers`);
  }

  createDataProvider(organizationId: string, input: CreateDataProviderInput): Promise<DataProvider> {
    return this.request(`/api/v1/organizations/${encodeURIComponent(organizationId)}/data-providers`, {
      method: 'POST', body: input,
    });
  }

  updateDataProvider(organizationId: string, providerId: string, input: UpdateDataProviderInput): Promise<DataProvider> {
    return this.request(`/api/v1/organizations/${encodeURIComponent(organizationId)}/data-providers/${encodeURIComponent(providerId)}`, {
      method: 'PATCH', body: input,
    });
  }

  previewDataProviderDeletion(organizationId: string, providerId: string): Promise<ProviderDeletionPreview> {
    return this.request(`/api/v1/organizations/${encodeURIComponent(organizationId)}/data-providers/${encodeURIComponent(providerId)}/deletion-preview`);
  }

  deleteDataProvider(organizationId: string, providerId: string, confirmedStationIds: string[]): Promise<void> {
    return this.request(`/api/v1/organizations/${encodeURIComponent(organizationId)}/data-providers/${encodeURIComponent(providerId)}`, {
      method: 'DELETE', body: { confirmedStationIds }, expectNoContent: true,
    });
  }

  linkStationDataProvider(organizationId: string, stationId: string, dataProviderId: string, providerStationId: string): Promise<void> {
    return this.request(`/api/v1/organizations/${encodeURIComponent(organizationId)}/stations/${encodeURIComponent(stationId)}/data-provider`, {
      method: 'PUT', body: { dataProviderId, providerStationId },
    });
  }

  unlinkStationDataProvider(organizationId: string, stationId: string): Promise<void> {
    return this.request(`/api/v1/organizations/${encodeURIComponent(organizationId)}/stations/${encodeURIComponent(stationId)}/data-provider`, {
      method: 'DELETE', expectNoContent: true,
    });
  }
}
