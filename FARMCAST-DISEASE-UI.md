# FarmCast station disease models

The FarmCast dashboard now displays the five Java disease models implemented in the backend. Open **Dashboard → Farmcast**, choose a station, and open the **Diseases** tab. Season totals, forecast charts and the daily summary are under **Growing conditions**.

Deploy the backend disease-model update before this frontend. The frontend uses these station-scoped routes:

```text
GET /api/v1/organizations/{organizationId}/stations/{stationId}/diseases
GET /api/v1/organizations/{organizationId}/stations/{stationId}/diseases/models
GET /api/v1/organizations/{organizationId}/stations/{stationId}/diseases/settings
PUT /api/v1/organizations/{organizationId}/stations/{stationId}/diseases/settings
```

No new frontend runtime dependencies, environment variables or database migrations are required. The existing Cognito access token and API error handling apply to every request.

## Choosing the models shown

**Show all**, **Hide all** and the model checkboxes apply at once and save to the station's settings:

| Action | Saved `modelIds` | Screen |
|---|---|---|
| Show all, or every box checked | `null` (includes models added later) | Every model |
| Some boxes checked | The selected IDs | Only those models |
| Hide all | `[]` | No cards, charts or timeline; polling stops |

The selection belongs to the station, so everyone in the organization sees it. Only owners and administrators can change it. Rapid clicks save the last choice; a failed save returns to the saved selection and shows an error.

**Powdery mildew index** follows the same controls. It comes from the forecast products endpoint, not the disease catalog, so the backend cannot store its checkbox: the choice is kept per station in the browser. Without one, the index appears only when every model is shown. Its risk levels follow the [UC Davis index for grapes](https://ipm.ucanr.edu/agriculture/grape/powdery-mildew/):

| Index | Level | Color |
|---|---|---|
| 0–30 | Low | Green |
| Above 30, below 60 | Moderate | Yellow |
| 60–100 | High | Red |

UC publishes 0–30, 40–50 and 60 or above; values in the gaps count as moderate. The backend calculates one value per local day (`products.daily[].values.POWDERY_MILDEW`); deploy it before this frontend. Days without a value show **Needs 10 days of history**.

## Results

| Model | Main readout | Additional charts |
|---|---|---|
| Almond Alternaria leaf spot | Seven-day DSV | Daily DSV, wet hours, wet-hour temperature |
| Lettuce downy mildew | Infection conditions met / not met | Morning wetness, first-three-hour and following-four-hour temperatures, infection conditions |
| Pistachio Alternaria late blight | Seven-day DSV | Daily DSV, wet hours, wet-hour temperature |
| Citrus Alternaria brown spot | Points since the season or recorded-spray baseline | Daily points and complete 5/7/10/14-day sums |
| Spinach downy mildew | Light-infection progress | Light, moderate and severe infection-progress percentages |

Each card shows its risk, next forecast risk, forecast peak, latest observed result and chart. Cards are sorted by urgency:

- **At risk now**: the threshold is reached today or by an observation no older than yesterday, or an infection was observed in the last 24 hours.
- **Risk forecast**: a forecast day reaches the threshold.
- **Risk unknown**: there are no usable values, or the model has no known threshold.
- **No risk in available days**: nothing is reached, but some days have no data.
- **No risk forecast**: every day has data and none reaches the threshold.

Lettuce is at risk when infection conditions are met, and spinach at 100% light-infection progress. The other models use the station threshold or the model default. The **Risk timeline** shows the highest value per model and local day.

Empty boxes state the reason: **Set season start** (opens the settings for owners and administrators), **Needs 7 complete days**, **Incomplete since start date**, **Missing weather hours**, **Before season start** or **Before last spray date**. Notes under the table name the days with missing hours.

One request with `includeSeries=true` loads every selected model. Results refresh when they expire. Existing results stay visible during a refresh or after a failure; network, 408, 429 and 5xx errors retry after 10 seconds, doubling up to 5 minutes. HTTP 401 and 403 clear the results.

## Per-station settings

Open **Model settings** or **Disease model settings** to:

- Set the disease season start and the humidity/rain thresholds used to estimate leaf wetness.
- Override almond, pistachio or citrus thresholds under **Model parameters**, or leave them blank to use defaults.
- Set citrus infestation level and the last recorded spray date.

Owners and administrators can save settings. Other members can inspect them through disabled controls. Backend authorization remains authoritative.

The last spray is entered as a station-local date because the citrus model accumulates daily. A changed date is sent as that local day's midnight in UTC; an unchanged saved timestamp is preserved exactly. Rain thresholds display in millimeters or inches according to the selected units and are saved in canonical millimeters. Temperature charts follow Celsius/Fahrenheit preferences; DSV, points and percentages retain their own units.

Citrus cumulative totals require a season start or recorded spray date. Until configured, the card shows **Setup required** and offers **Set accumulation dates**. Daily points and complete rolling sums remain available in its details. Record only an application that happened; points restart on the following local day.

Disease settings are separate from the existing GDD/chilling season settings. Saving them preserves unrelated model options and the station's other metadata.

## Availability and validation

Weather gaps, absent observations/forecasts, estimated wetness and incomplete baselines are identified in the interface. Missing data never becomes a zero-risk value. The model information also identifies local-calibration requirements and the pending California/cultivar applicability check for citrus.

If the new endpoints are unavailable, the disease section offers a retry while the existing FarmCast views remain usable. Deploying the backend update enables the new routes.

English and Spanish cover model names, controls, notices and validation messages. Dates follow the station time zone, including daylight-saving changes. The layout adapts to desktop and phone widths; tables scroll within their own containers.

Leaving with unsaved settings or season dates asks for confirmation.

## Development checks

```bash
pnpm --filter @benchmark/web test:diseases
pnpm --filter @benchmark/web check:localization
pnpm build
```

To run all current Node tests:

```bash
cd apps/web
node --experimental-transform-types --test scripts/*.test.mjs
```

## Source layout

- `packages/domain/src/diseases.ts`: backend response and settings types.
- `packages/api/src/index.ts`: authenticated disease endpoint methods.
- `StationDiseasePanel`: page section; `DiseaseModelPicker`, `DiseaseRiskTimeline`, `DiseaseCard` and `DiseaseModelSettings` are its parts.
- `stationDiseaseStore`: requests, polling, retries and serialized saves. `useStationDiseases` binds it to React.
- `diseaseRisk`: risk level, next risk, peak and timeline days.
- `diseaseModels`: display, date, validation and settings-conversion helpers.
- `unsavedChanges`: confirmation before leaving an edited form.

New backend models appear in the catalog automatically. Add model-specific metric descriptors, names and translations when a future model needs additional units or controls.
