import { StationExplorer } from './explorer/StationExplorer';
import { loadCatalog } from './explorer/catalog';
import { ForecastIcon, BurncastIcon, FarmcastIcon, SafecastIcon } from './components/ProductIcons';
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  CheckCircle2,
  CreditCard,
  ChevronRight,
  CircleAlert,
  Gauge,
  History,
  LoaderCircle,
  LogOut,
  MapPin,
  Plus,
  RadioTower,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  UserRound,
} from 'lucide-react';
import { BenchmarkApi, BenchmarkApiError } from '@benchmark/api';
import { CognitoPkceAuth } from '@benchmark/auth';
import type { CurrentUser, Site, UserSettings, WeatherStation, UserLanguage, DisplayUnits, Plan } from '@benchmark/domain';
import { hasValidationErrors, validateStation } from '@benchmark/validation';
import type { StationValidationErrors } from '@benchmark/validation';
import { AddressSearch } from './components/AddressSearch';
import { BrandLogo } from './components/BrandLogo';
import { ForecastProductsDashboard } from './components/ForecastProductsDashboard';
import { ForecastDashboard } from './components/ForecastDashboard';
import { ObservationsDashboard } from './components/ObservationsDashboard';
import { DataProviders } from './components/DataProviders';
import { OrganizationMembers } from './components/OrganizationMembers';
import { OrganizationInvitations } from './components/OrganizationInvitations';
import { BillingSettings } from './components/BillingSettings';
import { AdminSubscriptions } from './components/AdminSubscriptions';
import { SeatPurchaseDialog } from './components/SeatPurchaseDialog';
import { MapPicker } from './components/MapPicker';
import { StationHardwareEditor } from './components/StationHardwareEditor';
import { StationSites } from './components/StationSites';
import { Expandable } from './components/motion/Expandable';
import { RollingNumber } from './components/motion/RollingNumber';
import { SuccessCheck } from './components/motion/SuccessCheck';
import { errorMessage, t } from './language';
import { confirmDiscard } from './unsavedChanges';
import { loadAppConfig } from './config';
import type { AppConfig, ConfigurationIssue } from './config';

type LoadState = 'idle' | 'loading' | 'success' | 'error';

type StationDraft = {
  name: string;
  siteId: string;
  latitude: string;
  longitude: string;
};

const emptyDraft: StationDraft = {
  name: '',
  siteId: '',
  latitude: '',
  longitude: '',
};

const INVITATION_TOKEN_KEY = 'benchmark.pendingInvitationToken';
const ACTIVE_ORGANIZATION_KEY = 'benchmark.activeOrganizationId';

function readError(error: unknown): string {
  if (error instanceof BenchmarkApiError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Something went wrong.';
}

function App() {
  const configResult = useMemo(() => loadAppConfig(), []);

  if (!configResult.ok) {
    return <ConfigurationError issues={configResult.issues} />;
  }

  return <ConfiguredApp config={configResult.config} />;
}

function ConfiguredApp({ config }: { config: AppConfig }) {
  const [invitationToken] = useState(() => {
    if (window.location.pathname === '/invitations/accept') {
      const token = new URLSearchParams(window.location.hash.slice(1)).get('token');
      if (token) sessionStorage.setItem(INVITATION_TOKEN_KEY, token);
      if (window.location.hash) window.history.replaceState({}, '', '/invitations/accept');
    } else if (window.location.pathname === '/' && sessionStorage.getItem(INVITATION_TOKEN_KEY)) {
      // Cognito logout returns to /; restore the pending invitation for another account.
      window.history.replaceState({}, '', '/invitations/accept');
    }
    return sessionStorage.getItem(INVITATION_TOKEN_KEY);
  });
  const auth = useMemo(
    () =>
      new CognitoPkceAuth({
        domain: config.cognitoDomain,
        clientId: config.cognitoClientId,
        redirectUri: config.cognitoRedirectUri,
        logoutUri: config.cognitoLogoutUri,
      }),
    [config],
  );
  const api = useMemo(
    () => new BenchmarkApi(config.apiBaseUrl, () => auth.getAccessToken()),
    [auth, config.apiBaseUrl],
  );

  const [authenticated, setAuthenticated] = useState(() => auth.isAuthenticated());
  const [callbackState, setCallbackState] = useState<LoadState>('idle');
  const [callbackError, setCallbackError] = useState<string | null>(null);
  const onUnauthorized = useCallback(() => {
    auth.clear();
    api.clearForecastCache();
    setAuthenticated(false);
  }, [auth, api]);

  useEffect(() => {
    if (window.location.pathname !== '/auth/callback') return;

    let cancelled = false;
    setCallbackState('loading');
    void auth
      .handleCallback()
      .then(() => {
        if (cancelled) return;
        setAuthenticated(true);
        setCallbackState('success');
        window.history.replaceState({}, '', invitationToken ? '/invitations/accept' : '/');
      })
      .catch((error) => {
        if (cancelled) return;
        setCallbackError(readError(error));
        setCallbackState('error');
      });

    return () => {
      cancelled = true;
    };
  }, [auth, invitationToken]);

  if (window.location.pathname === '/auth/callback' && callbackState !== 'success') {
    return <AuthCallback state={callbackState} error={callbackError} />;
  }

  if (!authenticated) {
    if (window.location.pathname === '/invitations/accept') {
      return <InvitationSignIn token={invitationToken}
        onLogin={() => void auth.begin('login')} onSignup={() => void auth.begin('signup')}
        onGoogle={() => void auth.beginWithProvider('Google')} googleEnabled={config.googleAuthEnabled} />;
    }
    return (
      <AuthScreen
        onLogin={() => void auth.begin('login')}
        onSignup={() => void auth.begin('signup')}
        onGoogle={() => void auth.beginWithProvider('Google')}
        googleEnabled={config.googleAuthEnabled}
      />
    );
  }

  if (window.location.pathname === '/invitations/accept') {
    return <InvitationAcceptance api={api} token={invitationToken}
      onSwitchAccount={() => auth.logout()} onAccepted={(organizationId) => {
        sessionStorage.removeItem(INVITATION_TOKEN_KEY);
        if (organizationId) sessionStorage.setItem(ACTIVE_ORGANIZATION_KEY, organizationId);
        window.location.replace('/settings/account');
      }} />;
  }

  return (
    <AuthenticatedApp
      api={api}
      onLogout={() => { api.clearForecastCache(); auth.logout(); }}
      onUnauthorized={onUnauthorized}
    />
  );
}

function ConfigurationError({ issues }: { issues: ConfigurationIssue[] }) {
  return (
    <div className="configuration-error-screen">
      <div className="configuration-error-card">
        <BrandLogo variant="blue" className="configuration-error-logo" />
        <div className="configuration-error-icon"><CircleAlert size={24} /></div>
        <span className="eyebrow">Configuration required</span>
        <h1>Benchmark couldn't start.</h1>
        <p>One or more required frontend environment variables are missing or invalid.</p>

        <ul className="configuration-error-list">
          {issues.map((issue) => (
            <li key={`${issue.key}:${issue.message}`}>
              <code>{issue.key}</code> {issue.message}
            </li>
          ))}
        </ul>

        <div className="configuration-help">
          <strong>Local setup</strong>
          <code>cp apps/web/.env.example apps/web/.env</code>
          <span>Then restart Vite with pnpm dev.</span>
        </div>
      </div>
    </div>
  );
}

function AuthCallback({ state, error }: { state: LoadState; error: string | null }) {
  return (
    <div className="callback-screen">
      <BrandLogo variant="blue" className="callback-logo" />
      {state === 'error' ? (
        <>
          <CircleAlert size={34} />
          <h1>We couldn't finish signing you in.</h1>
          <p>{error}</p>
          <a className="primary-button" href="/">Return to Benchmark</a>
        </>
      ) : (
        <>
          <LoaderCircle className="spin" size={34} />
          <h1>Signing you in…</h1>
          <p>Connecting your Cognito account to Benchmark.</p>
        </>
      )}
    </div>
  );
}

function InvitationSignIn({ token, onLogin, onSignup, onGoogle, googleEnabled }: {
  token: string | null;
  onLogin: () => void;
  onSignup: () => void;
  onGoogle: () => void;
  googleEnabled: boolean;
}) {
  return <div className="callback-screen invitation-accept-screen">
    <BrandLogo variant="blue" className="callback-logo" />
    {!token ? <><h1>Invitation link is missing</h1><p>Open the invitation link from your email.</p></> : <>
      <h1>Join your Benchmark organization</h1>
      <p>Sign in or create an account with the email address that received the invitation.</p>
      <button type="button" className="primary-button" onClick={onLogin}>Log in with email</button>
      <button type="button" className="secondary-button" onClick={onSignup}>Create account with email</button>
      {googleEnabled && <button type="button" className="secondary-button" onClick={onGoogle}>Continue with Google</button>}
    </>}
  </div>;
}

function InvitationAcceptance({ api, token, onSwitchAccount, onAccepted }: {
  api: BenchmarkApi;
  token: string | null;
  onSwitchAccount: () => void;
  onAccepted: (organizationId: string | null) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function accept() {
    if (!token || busy) return;
    setBusy(true);
    setError(null);
    try {
      const before = await api.getMe();
      await api.acceptInvitation(token);
      try {
        const after = await api.getMe();
        const existing = new Set(before.organizations.map((organization) => organization.id));
        const joined = after.organizations.find((organization) => !existing.has(organization.id));
        onAccepted(joined?.id ?? null);
      } catch {
        // Acceptance succeeded. Let the account page retry loading organizations.
        onAccepted(null);
      }
    } catch (cause) {
      setError(readError(cause));
      setBusy(false);
    }
  }

  return <div className="callback-screen invitation-accept-screen">
    <BrandLogo variant="blue" className="callback-logo" />
    <h1>Accept your invitation</h1>
    <p>Your signed-in email must match the address that received the invitation.</p>
    {!token ? <p>Invitation link is missing. Open the link from your email.</p> : <>
      {error && <div className="alert error"><CircleAlert size={18} /><span>{error}</span></div>}
      <button type="button" className="primary-button" disabled={busy} onClick={() => { void accept(); }}>
        {busy && <LoaderCircle className="spin" size={16} />} Accept invitation
      </button>
      <button type="button" className="text-button" disabled={busy} onClick={onSwitchAccount}>Use a different account</button>
    </>}
  </div>;
}

function GoogleMark() {
  return (
    <svg className="google-mark" viewBox="0 0 18 18" aria-hidden="true">
      <path fill="#4285F4" d="M17.64 9.205c0-.638-.057-1.252-.164-1.841H9v3.482h4.844a4.14 4.14 0 0 1-1.797 2.716v2.258h2.909c1.703-1.568 2.684-3.88 2.684-6.615Z" />
      <path fill="#34A853" d="M9 18c2.43 0 4.468-.806 5.956-2.18l-2.909-2.258c-.806.54-1.835.859-3.047.859-2.344 0-4.328-1.585-5.037-3.714H.956v2.332A8.999 8.999 0 0 0 9 18Z" />
      <path fill="#FBBC05" d="M3.963 10.707A5.41 5.41 0 0 1 3.682 9c0-.592.102-1.168.281-1.707V4.961H.956A9 9 0 0 0 0 9c0 1.452.347 2.827.956 4.039l3.007-2.332Z" />
      <path fill="#EA4335" d="M9 3.579c1.322 0 2.507.454 3.44 1.346l2.582-2.582C13.464.892 11.426 0 9 0A8.999 8.999 0 0 0 .956 4.961l3.007 2.332C4.672 5.164 6.656 3.579 9 3.579Z" />
    </svg>
  );
}

function AuthScreen({ onLogin, onSignup, onGoogle, googleEnabled }: { onLogin: () => void; onSignup: () => void; onGoogle: () => void; googleEnabled: boolean }) {
  return (
    <div className="auth-layout">
      <section className="auth-hero">
        <BrandLogo variant="white" className="auth-logo" />
        <div className="auth-copy">
          <span className="eyebrow light">Benchmark Labs weather intelligence</span>
          <h1>Your weather network starts with one station.</h1>
          <p>
            Sign in to Benchmark Labs, configure your first station, and build from there.
          </p>
        </div>
        <div className="auth-feature-row">
          <div><RadioTower size={19} /><span>Stations</span></div>
          <div><Gauge size={19} /><span>Forecasts</span></div>
          <div><SlidersHorizontal size={19} /><span>Configuration</span></div>
        </div>
      </section>

      <section className="auth-panel-wrap">
        <div className="auth-panel">
          <div className="auth-panel-mark"><BrandLogo variant="icon" /></div>
          <span className="eyebrow">Welcome to Benchmark Labs</span>
          <h2>Sign in to continue</h2>
          {/*<p className="muted">*/}
          {/*  Authentication is handled securely by your Benchmark Cognito account.*/}
          {/*</p>*/}

          {googleEnabled && (
            <>
              <button className="google-button wide" type="button" onClick={onGoogle}>
                <GoogleMark />
                Continue with Google
              </button>

              <div className="auth-divider" role="separator" aria-label="or">
                <span>or</span>
              </div>
            </>
          )}

          <button className="primary-button wide" type="button" onClick={onLogin}>
            Log in with email <ChevronRight size={17} />
          </button>
          <button className="secondary-button wide" type="button" onClick={onSignup}>
            Create account with email
          </button>

          {/*<div className="auth-footnote">*/}
          {/*  New accounts are provisioned automatically on the first authenticated API request.*/}
          {/*</div>*/}
        </div>
      </section>
    </div>
  );
}

function AuthenticatedApp({
  api,
  onLogout,
  onUnauthorized,
}: {
  api: BenchmarkApi;
  onLogout: () => void;
  onUnauthorized: () => void;
}) {
  type DashboardPage = 'forecast' | 'burncast' | 'farmcast' | 'safecast' | 'observations' | 'historic';
  type SettingsPage = 'stations' | 'data-providers' | 'account' | 'billing';
  type AppRoute =
    | { section: 'dashboard'; page: DashboardPage }
    | { section: 'settings'; page: SettingsPage }
    | { section: 'admin'; page: 'organizations' };

  const parseRoute = useCallback((pathname: string): AppRoute | null => {
    const normalized = pathname.replace(/\/+$/, '') || '/';
    if (normalized === '/admin' || normalized === '/admin/organizations' || normalized === '/admin/subscriptions') {
      return { section: 'admin', page: 'organizations' };
    }
    if (normalized === '/dashboard' || normalized === '/dashboard/forecast') {
      return { section: 'dashboard', page: 'forecast' };
    }
    for (const page of ['burncast', 'farmcast', 'safecast'] as const) {
      if (normalized === `/dashboard/${page}`) return { section: 'dashboard', page };
    }
    if (normalized === '/dashboard/observations') {
      return { section: 'dashboard', page: 'observations' };
    }
    if (normalized === '/dashboard/historic') {
      return { section: 'dashboard', page: 'historic' };
    }
    if (normalized === '/settings' || normalized === '/settings/stations') {
      return { section: 'settings', page: 'stations' };
    }
    if (normalized === '/settings/billing' || normalized === '/subscribe') return { section: 'settings', page: 'billing' };
    if (normalized === '/settings/data-providers') return { section: 'settings', page: 'data-providers' };
    if (normalized === '/settings/account') {
      return { section: 'settings', page: 'account' };
    }
    return null;
  }, []);

  const routePath = useCallback((route: AppRoute): string =>
    `/${route.section}/${route.page}`, []);

  const [me, setMe] = useState<CurrentUser | null>(null);
  const [membershipRevision, setMembershipRevision] = useState(0);
  const [buySeatsFor, setBuySeatsFor] = useState<string | null>(null);
  const [selectedOrganizationId, setSelectedOrganizationId] = useState(() => sessionStorage.getItem(ACTIVE_ORGANIZATION_KEY));
  const [userSettings, setUserSettings] = useState<UserSettings | null>(null);
  const [sites, setSites] = useState<Site[]>([]);
  const [stations, setStations] = useState<WeatherStation[]>([]);
  const [stationByOrganization, setStationByOrganization] = useState<Record<string, string>>({});
  const [siteByOrganization, setSiteByOrganization] = useState<Record<string, string>>({});
  const [state, setState] = useState<LoadState>('loading');
  const [error, setError] = useState<string | null>(null);
  const languageRef = useRef<UserLanguage>('en');
  const [route, setRoute] = useState<AppRoute | null>(() => parseRoute(window.location.pathname));

  const routeRef = useRef(route); routeRef.current = route;
  const navigate = useCallback((nextRoute: AppRoute, replace = false) => {
    if (!confirmDiscard(languageRef.current)) return;
    setBuySeatsFor(null);
    const path = routePath(nextRoute);
    if (replace) window.history.replaceState({}, '', path);
    else window.history.pushState({}, '', path);
    setRoute(nextRoute);
  }, [routePath]);

  useEffect(() => {
    const handlePopState = () => {
      // The browser has already moved; restore the address when the user decides to stay.
      if (routeRef.current && !confirmDiscard(languageRef.current)) {
        window.history.pushState({}, '', routePath(routeRef.current));
        return;
      }
      setBuySeatsFor(null); setRoute(parseRoute(window.location.pathname)); };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [parseRoute, routePath]);

  const organization = useMemo(
    () => me?.organizations.find((item) => item.id === selectedOrganizationId)
      ?? me?.organizations.find((item) => item.organizationStatus === 'ACTIVE') ?? me?.organizations[0] ?? null,
    [me, selectedOrganizationId],
  );

  useEffect(() => {
    if (!organization || organization.organizationStatus !== 'ACTIVE') return;
    // Start after the authenticated shell is ready; never block account/forecast loading.
    const timer = window.setTimeout(() => { void loadCatalog(api, organization.id).catch(() => {}); }, 0);
    return () => window.clearTimeout(timer);
  }, [api, organization?.id, organization?.organizationStatus]);

  const stationToView = organization ? stationByOrganization[organization.id] ?? null : null;
  const siteToView = organization ? siteByOrganization[organization.id] ?? '' : '';
  const selectStation = (stationId: string) => {
    const station = stations.find(item => item.id === stationId);
    if (!organization || !station) return;
    setStationByOrganization(current => ({ ...current, [organization.id]: stationId }));
    // Keep an active site filter in sync when a station is selected elsewhere (e.g. Settings).
    setSiteByOrganization(current => current[organization.id] && current[organization.id] !== station.siteId
      ? { ...current, [organization.id]: station.siteId } : current);
  };
  const selectSite = (siteId: string) => {
    if (!organization) return;
    setSiteByOrganization(current => ({ ...current, [organization.id]: siteId }));
    const current = stations.find(station => station.id === stationToView) ?? stations[0];
    const firstInSite = stations.find(station => station.siteId === siteId);
    if (siteId && current?.siteId !== siteId && firstInSite) {
      setStationByOrganization(selected => ({ ...selected, [organization.id]: firstInSite.id }));
    }
  };
  const siteFilter = { sites, siteId: siteToView, onSiteChange: selectSite };

  const refresh = useCallback(async () => {
    setState('loading');
    setError(null);
    try {
      const nextMe = await api.getMe();
      const nextOrganization = nextMe.organizations.find((item) =>
        item.id === sessionStorage.getItem(ACTIVE_ORGANIZATION_KEY))
        ?? nextMe.organizations.find((item) => item.organizationStatus === 'ACTIVE') ?? nextMe.organizations[0];
      if (!nextOrganization && nextMe.systemRole !== 'SUPERADMIN') throw new Error('No Benchmark organization is available for this account.');

      const [nextSettings, nextSites, nextStations] = await Promise.all([
        api.getUserSettings(),
        nextOrganization?.organizationStatus === 'ACTIVE' ? api.listSites(nextOrganization.id) : Promise.resolve([]),
        nextOrganization?.organizationStatus === 'ACTIVE' ? api.listStations(nextOrganization.id) : Promise.resolve([]),
      ]);
      setMe(nextMe);
      setUserSettings(nextSettings);
      languageRef.current = nextSettings.metadata.language;
      setSites(nextSites);
      setStations(nextStations);
      setState('success');
    } catch (cause) {
      if (cause instanceof BenchmarkApiError && cause.status === 401) {
        onUnauthorized();
        return;
      }
      setError(errorMessage(cause, languageRef.current));
      setState('error');
    }
  }, [api, onUnauthorized]);

  const language: UserLanguage = userSettings?.metadata.language ?? 'en';
  const isSuperAdmin = me?.systemRole === 'SUPERADMIN';
  useEffect(() => {
    document.documentElement.lang = language;
    return () => { document.documentElement.lang = 'en'; };
  }, [language]);
  const units: DisplayUnits = userSettings?.metadata.units === 'IMPERIAL' ? 'IMPERIAL' : 'METRIC';

  async function saveSettings(metadata: { language: UserLanguage; units: DisplayUnits }) {
    const updated = await api.updateUserSettings(metadata);
    setUserSettings(updated);
    languageRef.current = updated.metadata.language;
  }

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Only choose a default destination when the user entered through the app root
  // (or another unknown URL). Explicit deep links are always preserved.
  useEffect(() => {
    if (state !== 'success' || route !== null) return;
    navigate(
      isSuperAdmin ? { section: 'admin', page: 'organizations' } : stations.length > 0
        ? { section: 'dashboard', page: 'forecast' }
        : { section: 'settings', page: 'stations' },
      true,
    );
  }, [navigate, route, state, stations.length, isSuperAdmin]);

  if ((state === 'loading' && !me) || route === null) {
    return (
      <div className="callback-screen">
        <BrandLogo variant="blue" className="callback-logo" />
        <LoaderCircle className="spin" size={34} />
        <h1>{t('Preparing your account…', language)}</h1>
        <p>{t('Loading your Benchmark organization and station settings.', language)}</p>
      </div>
    );
  }

  const logout = () => { if (confirmDiscard(language)) onLogout(); };

  const dashboardNav = [
    { page: 'forecast' as const, label: 'Forecast', icon: ForecastIcon },
    { page: 'burncast' as const, label: 'Burncast', icon: BurncastIcon },
    { page: 'farmcast' as const, label: 'Farmcast', icon: FarmcastIcon },
    { page: 'safecast' as const, label: 'Safecast', icon: SafecastIcon },
    { page: 'observations' as const, label: 'Observations', icon: RadioTower },
    { page: 'historic' as const, label: 'Historic', icon: History },
  ];

  const headerTitle = route.section === 'dashboard'
    ? route.page === 'forecast' ? 'Forecast'
      : route.page === 'observations' ? 'Observations'
      : route.page === 'historic' ? 'Historic' : route.page === 'burncast' ? 'Burncast' : route.page === 'farmcast' ? 'Farmcast' : 'Safecast'
    : route.section === 'admin' ? 'Organization administration'
    : route.page === 'billing' ? 'Billing' : route.page === 'account' ? 'Account' : route.page === 'data-providers' ? 'Data providers' : 'Weather stations';

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <BrandLogo variant="white" className="sidebar-logo" />
        <BrandLogo variant="icon" className="sidebar-icon-logo" />
        <div className="sidebar-label">{t('Workspace', language)}</div>
        <nav className="sidebar-nav">
          <button type="button" className={`nav-item ${route.section === 'dashboard' ? 'active' : ''}`}
            aria-current={route.section === 'dashboard' ? 'page' : undefined}
            onClick={() => navigate({ section: 'dashboard', page: 'forecast' })}>
            <Gauge size={17} /> <span>{t('Dashboard', language)}</span>
          </button>
          <button type="button" className={`nav-item ${route.section === 'settings' ? 'active' : ''}`}
            aria-current={route.section === 'settings' ? 'page' : undefined}
            onClick={() => navigate({ section: 'settings', page: 'stations' })}>
            <Settings size={17} /> <span>{t('Settings', language)}</span>
          </button>
          {isSuperAdmin && <button type="button" className={`nav-item ${route.section === 'admin' ? 'active' : ''}`}
            aria-current={route.section === 'admin' ? 'page' : undefined}
            aria-label={t('Admin', language)} title={t('Admin', language)}
            onClick={() => navigate({ section: 'admin', page: 'organizations' })}>
            <ShieldCheck size={17} /> <span>{t('Admin', language)}</span>
          </button>}
        </nav>

        <div className="sidebar-label settings-label">
          {t(route.section === 'dashboard' ? 'Dashboard' : route.section === 'admin' ? 'Admin' : 'Settings', language)}
        </div>
        <nav className="sidebar-nav">
          {route.section === 'dashboard' ? dashboardNav.map(({ page, label, icon: Icon }) => (
            <button type="button" key={page}
              className={`nav-item ${route.page === page ? 'secondary-active' : ''}`}
              aria-current={route.page === page ? 'page' : undefined}
              aria-label={t(label, language)}
              title={t(label, language)}
              onClick={() => navigate({ section: 'dashboard', page })}>
              <Icon size={17} /> <span>{t(label, language)}</span>
            </button>
          )) : route.section === 'settings' ? <>
            <button type="button" className={`nav-item ${route.page === 'stations' ? 'secondary-active' : ''}`}
              aria-current={route.page === 'stations' ? 'page' : undefined}
              onClick={() => navigate({ section: 'settings', page: 'stations' })}>
              <MapPin size={17} /> <span>{t('Stations', language)}</span>
            </button>
            <button type="button" className={`nav-item ${route.page === 'data-providers' ? 'secondary-active' : ''}`}
              aria-current={route.page === 'data-providers' ? 'page' : undefined}
              onClick={() => navigate({ section: 'settings', page: 'data-providers' })}>
              <RadioTower size={17} /> <span>{t('Data providers', language)}</span>
            </button>
            <button type="button" className={`nav-item ${route.page === 'billing' ? 'secondary-active' : ''}`}
              aria-current={route.page === 'billing' ? 'page' : undefined}
              onClick={() => navigate({ section: 'settings', page: 'billing' })}>
              <CreditCard size={17} /> <span>{t('Billing', language)}</span>
            </button>
            <button type="button" className={`nav-item ${route.page === 'account' ? 'secondary-active' : ''}`}
              aria-current={route.page === 'account' ? 'page' : undefined}
              onClick={() => navigate({ section: 'settings', page: 'account' })}>
              <UserRound size={17} /> <span>{t('Account', language)}</span>
            </button>
          </> : isSuperAdmin && <button type="button" className="nav-item secondary-active" aria-current="page"
            onClick={() => navigate({ section: 'admin', page: 'organizations' })}>
            <ShieldCheck size={17} /><span>{t('Organizations', language)}</span>
          </button>}
        </nav>

        <div className="sidebar-bottom">
          <div className="user-summary">
            <div className="avatar">{(me?.displayName || me?.email || 'B').charAt(0).toUpperCase()}</div>
            <div className="user-summary-copy">
              <strong>{me?.displayName || me?.email || t('Benchmark user', language)}</strong>
              <span>{language === 'es' ? `${t('plan', language)} ${t(organization?.plan ?? 'FREE', language)}` : `${organization?.plan ?? 'FREE'} plan`}</span>
            </div>
          </div>
          <button type="button" className="icon-button inverse" onClick={logout} aria-label={t('Log out', language)}>
            <LogOut size={17} />
          </button>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="topbar-mobile-brand">
            <BrandLogo variant="icon" />
          </div>
          <div className="topbar-title">
            <span className="eyebrow">{t(route.section === 'dashboard' ? 'Dashboard' : route.section === 'admin' ? 'Admin' : 'Settings', language)}</span>
            <h1>{t(headerTitle, language)}</h1>
          </div>
          <div className="topbar-actions">
            {route.section === 'admin' && isSuperAdmin && <span className="plan-pill pro platform-admin-pill">SUPERADMIN</span>}
            {organization && route.section !== 'admin' && <span className={`plan-pill ${organization.plan.toLowerCase()}`}>{t(organization.plan, language)}</span>}
            {route.section !== 'admin' && organization?.plan === 'FREE' && ['OWNER', 'ADMIN'].includes(organization.role) && <button type="button" className="secondary-button" onClick={() => navigate({ section: 'settings', page: 'billing' })}>{t('Upgrade plan', language)}</button>}
            <button type="button" className="icon-button mobile-logout" onClick={logout} aria-label={t('Log out', language)}>
              <LogOut size={17} />
            </button>
          </div>
        </header>

        <div className="content-wrap">
          {route.section === 'admin' && (isSuperAdmin
            ? <AdminSubscriptions api={api} language={language} onUnauthorized={onUnauthorized} onChanged={refresh} />
            : <div className="alert error" role="alert"><CircleAlert size={18} /><span>{t('Only platform SUPERADMIN users can access this page.', language)}</span></div>)}
          {route.section === 'dashboard' && <nav className="forecast-product-tabs" aria-label={t('Dashboard views', language)}>
            {dashboardNav.map(({ page, label }) => <button type="button" key={page}
              aria-current={route.page === page ? 'page' : undefined} className={route.page === page ? 'active' : ''}
              aria-label={t(label, language)}
              title={t(label, language)}
              onClick={() => navigate({ section: 'dashboard', page })}>{t(label, language)}</button>)}
          </nav>}
          {error && (
            <div className="alert error">
              <CircleAlert size={18} />
              <div><strong>{t('Unable to load settings', language)}</strong><span>{error}</span></div>
            </div>
          )}

          {organization && route.section === 'dashboard' && ['burncast', 'farmcast', 'safecast'].includes(route.page) && (
            <ForecastProductsDashboard api={api} organizationId={organization.id} stations={stations}
              canManage={organization.role === 'OWNER' || organization.role === 'ADMIN'}
              kind={route.page as 'burncast' | 'farmcast' | 'safecast'} units={units} language={language}
              onUnauthorized={onUnauthorized} focusStationId={stationToView} onStationChange={selectStation} {...siteFilter} />
          )}

          {organization && route.section === 'dashboard' && route.page === 'forecast' && (
            <ForecastDashboard api={api} organizationId={organization.id} stations={stations} units={units} language={language}
              focusStationId={stationToView} onStationChange={selectStation} onUnauthorized={onUnauthorized} {...siteFilter} />
          )}

          {organization && route.section === 'dashboard' && route.page === 'observations' && (
            <StationExplorer key={organization.id} api={api} organizationId={organization.id}
              language={language} units={units} onUnauthorized={onUnauthorized} />
          )}

          {organization && route.section === 'dashboard' && route.page === 'historic' && (
            <ObservationsDashboard api={api} organizationId={organization.id} stations={stations}
              plan={organization.plan} units={units} language={language} focusStationId={stationToView} onStationChange={selectStation}
              onUnauthorized={onUnauthorized} {...siteFilter} />
          )}

          {organization && route.section === 'settings' && route.page === 'billing' && (
            <BillingSettings key={organization.id} api={api} organization={organization}
              language={language} onChanged={refresh} onUnauthorized={onUnauthorized}
              onExit={() => navigate({ section: 'dashboard', page: 'forecast' })} />
          )}
          {organization && organization.organizationStatus === 'SUSPENDED' && route.section !== 'admin' && route.page !== 'billing' && (
            <div className="billing-notice"><CircleAlert size={18} /><span>{t('Your account is suspended. Resolve billing to restore access.', language)}</span>
              <button type="button" className="secondary-button" onClick={() => navigate({ section: 'settings', page: 'billing' })}>{t('Billing', language)}</button></div>
          )}
          {organization && route.section === 'settings' && route.page === 'stations' && stations.length >= organization.stationLimit && ['OWNER', 'ADMIN'].includes(organization.role) && (
            <section className="capacity-upsell" aria-labelledby="capacity-upsell-title">
              <span className="capacity-upsell-icon" aria-hidden="true"><MapPin size={18} /></span>
              <div className="capacity-upsell-copy">
                <strong id="capacity-upsell-title">{t('Need more station capacity?', language)}</strong>
                <span>{t('Add stations or move to a higher plan from Billing.', language)}</span>
              </div>
              <button type="button" className="secondary-button" onClick={() => navigate({ section: 'settings', page: 'billing' })}>{t('Upgrade or add capacity', language)}</button>
            </section>
          )}
          {organization && route.section === 'settings' && route.page === 'stations' && (
            <StationSettings key={organization.id} api={api} organizationId={organization.id}
              organizationRole={organization.role} onManageProviders={() => navigate({ section: 'settings', page: 'data-providers' })}
              stationLimit={organization.stationLimit} sites={sites} stations={stations}
              canManageSites={isSuperAdmin || ['OWNER', 'ADMIN'].includes(organization.role)}
              organizationActive={organization.organizationStatus === 'ACTIVE'}
              onManageBilling={() => navigate({ section: 'settings', page: 'billing' })}
              onSiteCreated={site => setSites(current => current.some(item => item.id === site.id) ? current : [...current, site])}
              onSiteUpdated={site => setSites(current => current.map(item => item.id === site.id ? site : item))}
              onSiteDeleted={siteId => setSites(current => current.filter(site => site.id !== siteId))}
              onCreated={refresh} language={language} onUnauthorized={onUnauthorized} plan={organization.plan}
              onLocationChanged={(stationId) => {
                selectStation(stationId);
                navigate({ section: 'dashboard', page: 'forecast' });
              }} />
          )}

          {organization && route.section === 'settings' && route.page === 'data-providers' && (
            <DataProviders key={organization.id} api={api} organizationId={organization.id}
              organizationRole={organization.role} plan={organization.plan} stations={stations}
              onProviderDeleted={providerId => setStations(current => current.map(station =>
                station.dataProviderId === providerId
                  ? { ...station, dataProviderId: null, provider: null, providerStationId: null }
                  : station))}
              language={language} onUnauthorized={onUnauthorized} />
          )}

          {route.section === 'settings' && route.page === 'account' && userSettings && <>
            {organization && me && me.organizations.length > 1 && <section className="station-form-card account-organization">
              <h2>{t('Organization', language)}</h2>
              <label className="field"><span>{t('Active organization', language)}</span>
                <select value={organization.id} onChange={(event) => {
                  const id = event.target.value;
                  setBuySeatsFor(null);
                  sessionStorage.setItem(ACTIVE_ORGANIZATION_KEY, id);
                  setSelectedOrganizationId(id);
                  void refresh();
                }}>
                  {me.organizations.filter((item) => item.organizationStatus !== 'CLOSED').map((item) =>
                    <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
            </section>}
            <UserPreferences settings={userSettings} onSave={saveSettings} onUnauthorized={onUnauthorized} />
            {organization && me && <OrganizationMembers key={`members:${organization.id}`} api={api}
              organizationId={organization.id} organizationRole={organization.role} currentUserId={me.id}
              onMembershipChanged={() => setMembershipRevision(value => value + 1)}
              language={language} onUnauthorized={onUnauthorized} />}
            {organization && <OrganizationInvitations key={`invitations:${organization.id}`} membershipRevision={membershipRevision} api={api} organizationId={organization.id}
              organizationRole={organization.role} seatLimit={organization.seatLimit}
              language={language} onUnauthorized={onUnauthorized} onBuySeats={() => setBuySeatsFor(organization.id)} />}
            {organization && buySeatsFor === organization.id && ['OWNER', 'ADMIN'].includes(organization.role) &&
              <SeatPurchaseDialog key={`seats:${organization.id}`} api={api} organization={organization} language={language}
                onUnauthorized={onUnauthorized} onClose={() => setBuySeatsFor(null)}
                onChanged={async () => { await refresh(); setMembershipRevision(value => value + 1); }} />}
          </>}
        </div>
      </main>

      <nav className={`mobile-bottom-nav${isSuperAdmin ? ' has-admin' : ''}`} aria-label={t('Primary navigation', language)}>
        <button type="button" className={route.section === 'dashboard' ? 'active' : ''}
          aria-current={route.section === 'dashboard' ? 'page' : undefined}
          onClick={() => navigate({ section: 'dashboard', page: 'forecast' })}>
          <Gauge size={20} />
          <span>{t('Dashboard', language)}</span>
        </button>
        <button type="button" className={route.section === 'settings' && route.page === 'stations' ? 'active' : ''}
          aria-current={route.section === 'settings' && route.page === 'stations' ? 'page' : undefined}
          onClick={() => navigate({ section: 'settings', page: 'stations' })}>
          <MapPin size={20} />
          <span>{t('Stations', language)}</span>
        </button>
        <button type="button" className={route.section === 'settings' && route.page === 'data-providers' ? 'active' : ''}
          aria-current={route.section === 'settings' && route.page === 'data-providers' ? 'page' : undefined}
          onClick={() => navigate({ section: 'settings', page: 'data-providers' })}>
          <RadioTower size={20} /><span>{t('Providers', language)}</span>
        </button>
        <button type="button" className={route.section === 'settings' && route.page === 'billing' ? 'active' : ''}
          aria-current={route.section === 'settings' && route.page === 'billing' ? 'page' : undefined}
          onClick={() => navigate({ section: 'settings', page: 'billing' })} aria-label={t('Billing', language)}>
          <CreditCard size={20} /><span>{t('Billing', language)}</span>
        </button>
        <button type="button" className={route.section === 'settings' && route.page === 'account' ? 'active' : ''}
          aria-current={route.section === 'settings' && route.page === 'account' ? 'page' : undefined}
          onClick={() => navigate({ section: 'settings', page: 'account' })} aria-label={t('Account', language)}>
          <UserRound size={20} />
          <span>{t('Account', language)}</span>
        </button>
        {isSuperAdmin && <button type="button" className={route.section === 'admin' ? 'active' : ''}
          aria-current={route.section === 'admin' ? 'page' : undefined}
          onClick={() => navigate({ section: 'admin', page: 'organizations' })} aria-label={t('Admin', language)}>
          <ShieldCheck size={20} /><span>Admin</span>
        </button>}
      </nav>
    </div>
  );
}

function FutureDashboardPage({ icon, title, description, language }: {
  icon: ReactNode;
  title: string;
  description: string;
  language: UserLanguage;
}) {
  return (
    <section className="station-form-card future-dashboard-page">
      <div className="future-dashboard-icon">{icon}</div>
      <span className="eyebrow">{t('Coming soon', language)}</span>
      <h2>{title}</h2>
      <p>{description}</p>
    </section>
  );
}

function UserPreferences({ settings, onSave, onUnauthorized }: {
  settings: UserSettings;
  onSave: (metadata: { language: UserLanguage; units: DisplayUnits }) => Promise<void>;
  onUnauthorized: () => void;
}) {
  const [language, setLanguage] = useState<UserLanguage>(settings.metadata.language);
  const [units, setUnits] = useState<DisplayUnits>(settings.metadata.units);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setLanguage(settings.metadata.language);
    setUnits(settings.metadata.units);
  }, [settings]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      await onSave({ language, units });
      setSaved(true);
    } catch (cause) {
      if (cause instanceof BenchmarkApiError && cause.status === 401) {
        onUnauthorized();
        return;
      }
      setError(errorMessage(cause, language));
    } finally {
      setSaving(false);
    }
  }

  return <form className="station-form-card user-preferences" onSubmit={(event) => void submit(event)}>
    <h2>{t('Your preferences', language)}</h2>
    <p>{t('These choices apply to all your stations and devices.', language)}</p>
    <div className="user-preferences-fields">
      <label className="field">
        <span>{t('Language', language)}</span>
        <select value={language} onChange={(event) => { setLanguage(event.target.value as UserLanguage); setSaved(false); }}>
          <option value="en">English</option>
          <option value="es">Español</option>
        </select>
      </label>
      <label className="field">
        <span>{t('Units', language)}</span>
        <select value={units} onChange={(event) => { setUnits(event.target.value as DisplayUnits); setSaved(false); }}>
          <option value="METRIC">{t('Metric (°C, m/s, mm)', language)}</option>
          <option value="IMPERIAL">{t('Imperial (°F, mph, in)', language)}</option>
        </select>
      </label>
    </div>
    {error && <div className="alert error compact"><CircleAlert size={17} /><span>{error}</span></div>}
    <div className="user-preferences-actions">
      <button className="primary-button" type="submit" disabled={saving ||
          (language === settings.metadata.language && units === settings.metadata.units)}>
        {saving ? <LoaderCircle className="spin" size={17} /> : <CheckCircle2 size={17} />}
        {t('Save preferences', language)}
      </button>
      {saved && <span className="success-status" role="status"><SuccessCheck size={17} />{t('Saved', language)}</span>}
    </div>
  </form>;
}

function StationSettings({
  api,
  organizationId,
  stationLimit,
  organizationRole,
  onManageProviders,
  sites,
  stations,
  onCreated,
  language,
  onUnauthorized,
  plan,
  onLocationChanged,
  canManageSites,
  organizationActive,
  onManageBilling,
  onSiteCreated,
  onSiteUpdated,
  onSiteDeleted,
}: {
  api: BenchmarkApi;
  organizationId: string;
  stationLimit: number;
  organizationRole: string;
  onManageProviders: () => void;
  sites: Site[];
  stations: WeatherStation[];
  onCreated: () => Promise<void>;
  language: UserLanguage;
  onUnauthorized: () => void;
  plan: Plan;
  onLocationChanged: (stationId: string) => void;
  canManageSites: boolean;
  organizationActive: boolean;
  onManageBilling: () => void;
  onSiteCreated: (site: Site) => void;
  onSiteUpdated: (site: Site) => void;
  onSiteDeleted: (siteId: string) => void;
}) {
  const [siteFilterId, setSiteFilterId] = useState('');
  const [showForm, setShowForm] = useState(stations.length === 0);
  const [selectedStationId, setSelectedStationId] = useState<string | null>(null);
  const [draft, setDraft] = useState<StationDraft>(() => ({ ...emptyDraft, siteId: sites[0]?.id ?? '' }));
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<StationValidationErrors>({});

  useEffect(() => {
    if (sites.some(site => site.id === draft.siteId)) return;
    const fallback = sites[0]?.id ?? '';
    if (draft.siteId !== fallback) setDraft(current => ({ ...current, siteId: fallback }));
  }, [draft.siteId, sites]);

  useEffect(() => {
    if (stations.length === 0) setShowForm(true);
  }, [stations.length]);

  useEffect(() => {
    if (!selectedStationId || !siteFilterId) return;
    const selected = stations.find(station => station.id === selectedStationId);
    if (selected && selected.siteId !== siteFilterId) setSiteFilterId(selected.siteId);
  }, [selectedStationId, siteFilterId, stations]);

  const atLimit = stations.length >= stationLimit;
  const lat = draft.latitude === '' ? null : Number(draft.latitude);
  const lon = draft.longitude === '' ? null : Number(draft.longitude);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const input = {
      siteId: draft.siteId || null,
      name: draft.name.trim(),
      latitude: Number(draft.latitude),
      longitude: Number(draft.longitude),
      metadata: null,
    };
    const errors = validateStation(input);
    setFieldErrors(errors);
    if (hasValidationErrors(errors)) return;

    setSubmitting(true);
    setFormError(null);
    try {
      const createdStation = await api.createStation(organizationId, input);
      setSelectedStationId(createdStation.id);
      setDraft({ ...emptyDraft, siteId: createdStation.siteId });
      if (siteFilterId) setSiteFilterId(createdStation.siteId);
      setShowForm(false);
      await onCreated();
    } catch (cause) {
      setFormError(errorMessage(cause, language));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <section className="page-heading-row">
        <div>
          <h2>{t(stations.length === 0 ? 'Set up your first station' : 'Your stations', language)}</h2>
          <p>
            {t("Benchmark uses each station's precise coordinates to resolve timezone and weather data.", language)}
          </p>
        </div>
        {stations.length > 0 && !showForm && (
          <button className="primary-button" type="button" onClick={() => {
            setDraft(current => ({ ...current, siteId: siteFilterId || current.siteId }));
            setShowForm(true);
          }} disabled={atLimit}>
            <Plus size={16} /> {t('Add station', language)}
          </button>
        )}
      </section>

      <div className="usage-card">
        <div>
          <span className="eyebrow">{t('Station capacity', language)}</span>
          <strong><RollingNumber value={String(stations.length)} /> {t('of', language)} <RollingNumber value={String(stationLimit)} /></strong>
        </div>
        <div className="usage-track"><span style={{ width: `${Math.min(100, (stations.length / Math.max(1, stationLimit)) * 100)}%` }} /></div>
      </div>

      <StationSites api={api} organizationId={organizationId} plan={plan} canManage={canManageSites}
        active={organizationActive} sites={sites} stations={stations} language={language}
        onUnauthorized={onUnauthorized} onManageBilling={onManageBilling}
        selectedStationId={selectedStationId} siteFilterId={siteFilterId} onSiteUpdated={onSiteUpdated}
        onSiteDeleted={siteId => {
          onSiteDeleted(siteId);
          if (siteFilterId === siteId) setSiteFilterId('');
          setDraft(current => current.siteId === siteId ? { ...current, siteId: sites.find(site => site.id !== siteId)?.id ?? '' } : current);
        }}
        onSiteFilterChange={siteId => { setSiteFilterId(siteId); setSelectedStationId(null); }}
        onSelectStation={stationId => setSelectedStationId(current => current === stationId ? null : stationId)}
        renderStationDetails={station =>
          <StationHardwareEditor api={api} organizationId={organizationId}
            station={station} sites={sites} language={language} onChanged={onCreated}
            canManageProviders={['OWNER', 'ADMIN'].includes(organizationRole)} onManageProviders={onManageProviders}
            onUnauthorized={onUnauthorized} plan={plan} onLocationChanged={onLocationChanged} />}
        onSiteCreated={site => {
          onSiteCreated(site);
          setDraft(current => ({ ...current, siteId: site.id }));
        }} />

      <Expandable open={showForm && !atLimit}>
        <form className="station-form-card" onSubmit={submit}>
          <div className="form-card-heading">
            <div>
              <span className="eyebrow">{t('Station configuration', language)}</span>
              <h3>{t(stations.length === 0 ? 'Tell us where your station is' : 'Add another station', language)}</h3>
            </div>
            {stations.length > 0 && (
              <button className="text-button" type="button" onClick={() => setShowForm(false)}>{t('Cancel', language)}</button>
            )}
          </div>

          {formError && <div className="alert error compact"><CircleAlert size={17} /><span>{formError}</span></div>}

          <div className="station-layout">
            <div className="station-form-fields">
              <label className="field">
                <span>{t('Station name', language)}</span>
                <input
                  value={draft.name}
                  onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                  placeholder={t('e.g. North Field', language)}
                  autoFocus
                />
                {fieldErrors.name && <small className="field-error">{t(fieldErrors.name, language)}</small>}
              </label>

              <label className="field">
                <span>{t('Site', language)}</span>
                <select aria-label={t('Site', language)} aria-describedby="station-create-site-hint"
                  value={draft.siteId} onChange={(event) => setDraft({ ...draft, siteId: event.target.value })}>
                  {sites.map((site) => <option value={site.id} key={site.id}>{site.name === 'Default Site' ? t('Default Site', language) : site.name}</option>)}
                </select>
                <small id="station-create-site-hint">{t('Choose a site to group this station.', language)}</small>
              </label>

              <div className="field">
                <span>{t('Find location', language)}</span>
                <AddressSearch
                  language={language}
                  onSelect={(location) =>
                    setDraft((current) => ({
                      ...current,
                      latitude: location.latitude.toFixed(6),
                      longitude: location.longitude.toFixed(6),
                    }))
                  }
                />
                <small>{t('Search, enter coordinates, or click the map.', language)}</small>
              </div>

              <div className="coordinate-grid">
                <label className="field">
                  <span>{t('Latitude', language)}</span>
                  <input
                    inputMode="decimal"
                    value={draft.latitude}
                    onChange={(event) => setDraft({ ...draft, latitude: event.target.value })}
                    placeholder="40.123456"
                  />
                  {fieldErrors.latitude && <small className="field-error">{t(fieldErrors.latitude, language)}</small>}
                </label>
                <label className="field">
                  <span>{t('Longitude', language)}</span>
                  <input
                    inputMode="decimal"
                    value={draft.longitude}
                    onChange={(event) => setDraft({ ...draft, longitude: event.target.value })}
                    placeholder="-96.123456"
                  />
                  {fieldErrors.longitude && <small className="field-error">{t(fieldErrors.longitude, language)}</small>}
                </label>
              </div>

              <button className="primary-button wide" type="submit" disabled={submitting}>
                {submitting ? <LoaderCircle className="spin" size={17} /> : <CheckCircle2 size={17} />}
                {t(submitting ? 'Saving station…' : 'Save station', language)}
              </button>
            </div>

            <div className="map-card">
              <MapPicker
                language={language}
                latitude={Number.isFinite(lat) ? lat : null}
                longitude={Number.isFinite(lon) ? lon : null}
                onChange={(latitude, longitude) =>
                  setDraft((current) => ({
                    ...current,
                    latitude: latitude.toFixed(6),
                    longitude: longitude.toFixed(6),
                  }))
                }
              />
              <div className="map-caption"><MapPin size={15} /> {t('Click or drag the pin to place the station.', language)}</div>
            </div>
          </div>
        </form>
      </Expandable>

      {atLimit && (
        <div className="alert neutral">
          <CheckCircle2 size={18} />
          <div><strong>{t('Station capacity reached', language)}</strong><span>{language === 'es' ? `Tu plan permite ${stationLimit} estaciones.` : `Your current plan allows ${stationLimit} station${stationLimit === 1 ? '' : 's'}.`}</span></div>
        </div>
      )}
    </>
  );
}

export default App;
