# Gladiator: Past 24 hours = last completed UTC day

The frontend adds **Past 24 hours**, meaning the previous complete UTC calendar day, from 00:00 UTC to the following 00:00 UTC. For example, a request at any time on December 2 evaluates December 1, 00:00–December 2, 00:00 UTC.

The backend uses the existing `days=1` daily-statistics path. It reads the existing committed `gladiator_daily` summaries. It does not score raw forecasts/observations on demand, add stored data, or change the daily scoring job. The earlier rolling implementation is superseded.

## Apply the correct patches

### If you have not applied the rolling patches

These patches are based on the backend with the Open-Meteo/Gladiator continuity changes, before the rolling feature, and on the uploaded frontend `benchmark-web-ui-main (36).zip`.

From the backend repository root:

```bash
git apply --check ~/Downloads/gladiator-completed-day-backend.patch
git apply ~/Downloads/gladiator-completed-day-backend.patch
```

From the frontend repository root:

```bash
git apply --check ~/Downloads/gladiator-completed-day-frontend.patch
git apply ~/Downloads/gladiator-completed-day-frontend.patch
```

### If you already applied the rolling patches or used the rolling ZIPs

Use the transition patches instead of the patches above. They remove the on-demand rolling scorer and frontend hour-based selection, then add the completed-day option. They preserve the earlier Open-Meteo model and Gladiator continuity work.

From the backend repository root:

```bash
git apply --check ~/Downloads/gladiator-rolling-to-completed-day-backend.patch
git apply ~/Downloads/gladiator-rolling-to-completed-day-backend.patch
```

From the frontend repository root:

```bash
git apply --check ~/Downloads/gladiator-rolling-to-completed-day-frontend.patch
git apply ~/Downloads/gladiator-rolling-to-completed-day-frontend.patch
```

Do not apply both variants to the same repository. If you use the updated complete backend/frontend ZIPs, these changes are already included.

## Deploy

1. Build and release the backend image through its normal application release pipeline.
2. Build and deploy the frontend. Its normal checks are `pnpm install --frozen-lockfile`, `pnpm typecheck`, and `pnpm build`.
3. Select **Past 24 hours** in Gladiator's evaluation-period selector. The helper text explains the UTC boundaries, and accuracy details display the exact completed UTC date.

Deploy the backend first so that `days=1` is supported before the frontend offers it. No Terraform, Helm-setting, database migration, bucket, retention, secret, or schedule changes are required. Infrastructure deployment alone preserves the current backend image and does not release new Java code.

## API and scoring

```text
GET /api/v1/organizations/{organizationId}/stations/{stationId}/gladiator?metric=TEMPERATURE&hoursFrom0Time=24&days=1
```

`days=1` selects the evaluation period. `hoursFrom0Time=24` independently selects 24-hour-ahead forecasts; other existing forecast leads still work. Supported evaluation periods are 1, 7, 15, and 30 completed UTC days. The default remains seven completed days.

The existing matched-sample count, coverage, metric definitions, daylight/wind/rain rules, model panels, station/source/location filters, policy identities, and committed revision checks are retained. The minimum number of scored dates is capped to the requested period, so a one-day result requires one scored date. With current defaults, a model still needs **12 matched samples and 50% coverage**; rainfall also keeps its event-count requirement. The 7/15/30-day comparisons retain their existing three-scored-day threshold. The API reports the actual effective minimums.

The established IBM/NOAA panel remains available while the expanded panel lacks enough matching history. IBM_GRAF continues to be displayed as Benchmark. No policy keys or old rows are renamed.

If the previous day's scoring job has not published a matching commit yet, the result remains pending. The endpoint does not silently use an older day or recalculate raw history. This keeps the same query pattern as the existing daily comparisons, over a smaller date range. The obsolete `evaluationHours` parameter is explicitly rejected to prevent an old frontend from silently receiving a different period.

## Frontend configuration

The options are in `apps/web/src/components/gladiator.ts`:

```ts
export const GLADIATOR_WINDOWS: readonly GladiatorWindow[] = [1, 7, 15, 30];
```

The `1` option is labeled **Past 24 hours**. There is no rolling 24/48-hour option. English and Spanish labels are included. Existing weather-first loading, request cancellation, stale-response checks, and the seven-day default are preserved.

## Validation

Automated checks cover UTC boundaries at a request time that falls on a different local date, one-day eligibility, unchanged sample/coverage requirements, longer-window thresholds, missing commits, revision checks, the real HTTP endpoint, obsolete rolling requests, frontend labels, `days=1` request encoding, and existing forecast/cache behavior. Docker-dependent Influx tests require Docker.
