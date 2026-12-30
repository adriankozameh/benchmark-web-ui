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

UC publishes 0–30, 40–50 and 60 or above; values in the gaps count as moderate. The timeline and chart read the backend's daily `products.daily[].values.POWDERY_MILDEW_MAX`, with support for a canonical daily `POWDERY_MILDEW` value when present. A missing value shows **Index unavailable**; absence alone does not establish a ten-day history requirement. The index is supplied by the forecast-products API, so the historical observation-reference column shows **Forecast only** for this row.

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

With the updated backend, `observationCutoff` is the exclusive end of the completed UTC observation batch, and `evaluationDate` is its last fully covered local calendar day. The panel displays both in station time, prepends an **Observed** reference column for `evaluationDate`, and keeps **Today** and the upcoming dates on their actual calendar dates. The historical chart starts relative to that observation reference day. Older backend responses remain supported without the reference column.

Pending hours from the observation cutoff to the current hour use available forecast weather and retain forecast provenance. The panel displays **Recent hours use forecasts until their observations are saved** when applicable. Genuine gaps remain part of the original coverage; the UI never skips a calendar day to make a rolling baseline look complete.

With `dataQuality` from the updated backend, all five station disease models require 80% usable weather hours per local day (normally 20/24). Small gaps on qualifying days are estimated from nearby original readings within that day and within observed or forecast data. Gaps without suitable original readings stay unknown. The panel shows original hours available. Each card reports its model-specific original and estimated hours and minimum daily coverage, with **Data ready · estimated** when applicable. Estimates may affect rain totals and wet-period timing; they are identified in the model notice and chart annotation. Days below the threshold remain unavailable. Older backend responses retain their existing labels.

Empty boxes state the reason: **Set season start** (opens the settings for owners and administrators), **Needs 7 qualifying days** (seven consecutive days with sufficient daily coverage), **Incomplete since start date**, **Missing weather hours**, **Before season start** or **Before last spray date**. Notes under the table name the days whose weather still blocks calculation.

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
