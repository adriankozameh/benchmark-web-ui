/** Station disease-model API. Numeric model values are stored in their canonical units. */
export type DiseaseModelMetadata = {
  id: string;
  name: string;
  crops: string[];
  target: string;
  timestep: string;
  decisionType: string;
  sourceProvenance: string;
  defaultThreshold: number | null;
  references: string[];
  notes: string;
};

export type DiseaseModelOptions = {
  threshold?: number | null;
  lastSprayAt?: string | null;
  infestation?: 'heavy' | 'moderate' | 'light' | null;
  [key: string]: unknown;
};

export type DiseaseSettings = {
  modelIds: string[] | null;
  seasonStart: string | null;
  wetnessRhThreshold: number;
  wetnessRainThresholdMm: number;
  models: Record<string, DiseaseModelOptions>;
  [key: string]: unknown;
};

export type DiseaseSampleState = 'COMPLETE' | 'INCOMPLETE_WEATHER' | 'INCOMPLETE_BASELINE'
  | 'BEFORE_SEASON' | 'BEFORE_BASELINE';

export type DiseaseSample = {
  time: string;
  localDate: string;
  forecast: boolean;
  state: DiseaseSampleState;
  values: Record<string, number>;
};

export type DiseaseEvent = {
  kind: string;
  time: string;
  start: string | null;
  end: string | null;
  severity: string;
  value: number;
  forecast: boolean;
  message: string;
};

export type DiseaseModelResult = {
  model: DiseaseModelMetadata;
  status: 'READY' | 'PARTIAL' | 'NO_DATA' | 'NEEDS_CONFIGURATION';
  summary: Record<string, unknown>;
  latestObserved: DiseaseSample | null;
  latestForecast: DiseaseSample | null;
  series: DiseaseSample[];
  events: DiseaseEvent[];
  notices: string[];
  /** Original model-specific coverage; estimates never increase usableHours. */
  dataQuality?: {
    minimumDailyCoveragePercent: number;
    gapFillMethod: string;
    expectedHours: number;
    usableHours: number;
    estimatedHours: number;
    days: Array<{ localDate: string; expectedHours: number; usableHours: number; estimatedHours: number; accepted: boolean }>;
  } | null;
};

export type StationDiseaseResponse = {
  organizationId: string;
  stationId: string;
  locationRevision: string | null;
  timeZone: string;
  generatedAt: string;
  /** Exclusive end of the completed UTC observation batch; newer hours are forecasts. */
  observationCutoff?: string;
  /** Last complete station-local calendar day before observationCutoff. */
  evaluationDate?: string;
  from: string;
  to: string;
  expiresAt: string;
  settings: DiseaseSettings;
  weather: {
    expectedHours: number;
    observedHours: number;
    forecastHours: number;
    usableHours: number;
    missingHours: number;
    leafWetnessSource: string;
    observationSources: string[];
    forecastPriority: string[];
  };
  results: DiseaseModelResult[];
  notices: string[];
};
