# FarmCast station disease models

The FarmCast dashboard now displays the five Java disease models implemented in the backend. Open **Dashboard → Farmcast**, choose a station, and use the **Crop disease models** section below the station controls.

Deploy the backend disease-model update before this frontend. The frontend uses these station-scoped routes:

```text
GET /api/v1/organizations/{organizationId}/stations/{stationId}/diseases
GET /api/v1/organizations/{organizationId}/stations/{stationId}/diseases/models
GET /api/v1/organizations/{organizationId}/stations/{stationId}/diseases/settings
PUT /api/v1/organizations/{organizationId}/stations/{stationId}/diseases/settings
```

No new frontend runtime dependencies, environment variables or database migrations are required. The existing Cognito access token and API error handling apply to every request.

## Results

| Model | Main readout | Additional charts |
|---|---|---|
| Almond Alternaria leaf spot | Seven-day DSV | Daily DSV, wet hours, wet-hour temperature |
| Lettuce downy mildew | Infection conditions met / not met | Morning wetness, first-three-hour and following-four-hour temperatures, infection conditions |
| Pistachio Alternaria late blight | Seven-day DSV | Daily DSV, wet hours, wet-hour temperature |
| Citrus Alternaria brown spot | Points since the season or recorded-spray baseline | Daily points and complete 5/7/10/14-day sums |
| Spinach downy mildew | Light-infection progress | Light, moderate and severe infection-progress percentages |

Cards show the latest complete observed and forecast samples, their dates, the applicable threshold and forecast event count. Events and charts cover the selected window, including earlier threshold crossings. The readiness badges describe the available data; the readouts and events describe modeled conditions.

**View model details** opens a chart, metric selector, event table and model information. Observed and forecast values have separate colors. Threshold lines appear for the relevant cumulative scores and 100% infection requirements. Missing values stay as gaps. A model can show valid daily scores while a cumulative baseline remains unavailable.

The existing forecast-period selector controls the number of forecast days. **History shown** requests a 7–366-day weather lookback and sets the visible historical chart range. A configured season or recorded-spray baseline may cause the backend to read earlier weather; the frontend retains the backend's calculated totals when clipping the displayed series.

Detailed series are requested only after a model is expanded. One detailed response is reused across models for that station, window and backend snapshot. Station, organization, location/settings refresh and time-window changes invalidate the displayed snapshot. Obsolete requests are canceled, late responses are ignored, and permission failures clear the previous results.

## Per-station settings

Open **Model settings** or **Disease model settings** to:

- Select the models relevant to the station. **Use all available models** retains the backend's automatic selection, including future models. A custom selection remains fixed; an empty selection disables evaluation.
- Use **Show all** to select all available models, including future additions, or **Hide all** to clear the selection. Individual checkboxes allow any subset. Click **Save model settings** to persist the selection in the backend and update the displayed model cards; it is restored when returning to the station or reloading the page. These controls preserve the station's other model inputs.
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

Delivery verification used 125 automated tests, including 30 new disease/API tests. Thirteen browser scenarios with test API responses covered desktop/mobile layout, chart reuse, percentage reference lines, Fahrenheit tooltips, saved dates, canonical rain thresholds, Spanish, member permissions, out-of-order station responses, permission denial, disabling all models and an unavailable backend. The production build and localization check passed.

## Source layout

- `packages/domain/src/diseases.ts`: backend response/settings types.
- `packages/api/src/index.ts`: authenticated disease endpoint methods.
- `StationDiseasePanel`: cards, model details, chart and event presentation.
- `DiseaseModelSettings`: station configuration form.
- `useStationDiseases`: scoped requests, cancellation, refresh and lazy series loading.
- `diseaseModels`: pure display, date, validation and settings-conversion helpers.

New backend models appear in the catalog automatically. Add model-specific metric descriptors, names and translations when a future model needs additional units or controls.
