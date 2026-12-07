# Gladiator Ring frontend

This frontend matches the Gladiator response in `quantbuddy-main (36).zip`.
It reads the authenticated station endpoint and displays the backend calculation;
it does not calculate rankings or query InfluxDB from the browser.

## Run and verify

This complete ZIP already contains the changes. No earlier patch is required.
Keep your existing `apps/web/.env.local` or deployment environment settings.

```bash
pnpm install --frozen-lockfile
pnpm typecheck
pnpm --filter @benchmark/web test:gladiator
pnpm --filter @benchmark/web test:forecast-daily
pnpm --filter @benchmark/web test:forecast-bars
pnpm --filter @benchmark/web check:localization
pnpm build
```

For local development, run `pnpm dev`. For deployment, use the existing frontend
release process. This display fix requires no backend, database, bucket, secret,
or infrastructure change. The backend must already have Gladiator enabled and
publish daily scores for the station.

## Results and provider selection

Each forecast chart shows a compact result below the plot: the measured winner
or the backend's explicitly labelled default, the calculation status, and a
legend showing the providers displayed for that metric. The information (`i`)
dialog retains the full accuracy table, observation source, completed UTC date
range, metric definitions, and diagnostic explanations. Wind-speed charts also
retain their wind-direction accuracy details there.

| Backend result | Display |
| --- | --- |
| `bestForecastBasis=STATISTICS`, matching winner, statistics available | Best performing badge; emphasize that model's line when its forecast is available |
| `bestForecastBasis=DEFAULT`, no statistics | Show the exact backend-selected model as Default, including Open-Meteo models |
| `bestForecastBasis=NONE` | No invented default or winner |
| Insufficient samples or rain events | Show the returned status and available accuracy; preserve the backend selection |
| Selected model has no forecast in the current view | Keep its result badge and explain the missing forecast; do not substitute another model |
| Loading or failed request | Show loading/error; do not show stale winners |

A measured result and forecast availability are distinct. Rankings may describe
a model that has no current forecast in the selected chart window. Its result
remains visible, but no other line is promoted to its place.

The frontend preserves the backend's public model identities. `IBM_GRAF` is
branded as `Benchmark` by the backend HTTP response layer. Open-Meteo model
identities, including `ECMWF_IFS_025`, `NOAA_GFS_COMBINED`, `DWD_ICON`, and
`NOAA_HRRR`, match forecast data directly.

## All providers and Top 3

Clicking **All providers** clears manual provider exclusions and displays every
model with a valid forecast for each metric in the current view. Provider chips
can then hide individual models manually.

Clicking **Top 3** also clears earlier manual exclusions, then uses that metric's
backend `topProviders`, capped at three distinct models. Each chart's legend
keeps the other available providers visible in gray. The selected models can
differ between temperature, humidity, rain, and other metrics. Global provider
chips remain manual filters; the legend on each chart shows its effective
selection.

Hiding a ranked provider manually does not promote a fourth model. If no rankings
exist, normal forecast visibility is retained with an explicit Top 3 unavailable
message; defaults never become a fabricated top three. If the ranked models have
no forecast in this view, an explicit message explains the empty selection.
Daily charts determine availability from the displayed daily aggregates.

The accuracy dialog identifies the actual backend `comparisonProviders`. The
backend can return its established IBM/NOAA comparison while the expanded model
comparison lacks sufficient matching history. This frontend displays that result
faithfully; showing all forecast models does not imply they have all been ranked.
Metrics without a Gladiator evaluator keep their existing display preference,
clearly labelled Default, and do not receive a measured ranking.

## Filters and loading

- Evaluation windows: 1, 7, 15, or 30 completed UTC days. **Past 24 hours** means
  the last completed UTC calendar day, not a rolling period.
- Forecast lead times: 24, 48, 120, 240, or 336 hours. This is independent of the
  evaluation window and the future forecast range.
- Defaults: 24-hour forecast lead and seven completed days.
- Hiding the Gladiator controls preserves the existing behavior: it resets the
  lead/window to the defaults while statistics continue loading.

Forecasts and current conditions finish loading before Gladiator requests begin.
Requests are authenticated, bypass browser caches, and run at most three metrics
at a time. Cancellation and response matching prevent obsolete results from
being attached to another station, location, metric, or filter selection.
English and Spanish result labels are supported.

## Validation

The automated Gladiator tests cover provider selection, Open-Meteo defaults and
winners, insufficient-data states, unavailable forecasts, per-metric legends,
completed-day requests, cancellation, source details, diagnostics, and language
support. Daily forecast and precipitation-bar regressions, TypeScript checks,
localization checks, and the production build are also included above.
