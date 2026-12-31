import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const root = path.resolve(import.meta.dirname, '..');
const files = [
  'src/App.tsx',
  'src/components/AddressSearch.tsx',
  'src/components/BillingSettings.tsx',
  'src/components/SeatPurchaseDialog.tsx',
  'src/components/MapPicker.tsx',
  'src/components/ForecastDashboard.tsx',
  'src/components/ChartInfo.tsx',
  'src/components/GladiatorControls.tsx',
  'src/components/GladiatorMetricSummary.tsx',
  'src/components/GladiatorProviderLegend.tsx',
  'src/components/CurrentConditionsBar.tsx',
  'src/components/NoaaImportStatus.tsx',
  'src/components/ForecastProductsDashboard.tsx',
  'src/components/StationDiseasePanel.tsx',
  'src/components/DiseaseModelSettings.tsx',
  'src/components/DiseaseCard.tsx',
  'src/components/PowderyMildewCard.tsx',
  'src/components/DiseaseModelPicker.tsx',
  'src/components/DiseaseRiskTimeline.tsx',
  'src/components/FarmcastTabs.tsx',
  'src/components/diseaseModels.ts',
  'src/components/StationPicker.tsx',
  'src/components/StationMap.tsx',
  'src/components/worldMap.ts',
  'src/components/BurncastDashboard.tsx',
  'src/components/OrganizationInvitations.tsx',
  'src/components/OrganizationMembers.tsx',
  'src/components/StationHardwareEditor.tsx',
  'src/components/StationSites.tsx',
  'src/components/SiteDialogs.tsx',
  'src/components/stationSiteRules.ts',
  'src/components/DataProviders.tsx',
  'src/components/AdminSubscriptions.tsx',
  'src/components/CreateAdminOrganization.tsx',
  'src/components/AdminOrganizationMembers.tsx',
  '../../packages/validation/src/index.ts',
];
const translationSource = ts.createSourceFile('language.ts', fs.readFileSync(path.join(root, 'src/language.ts'), 'utf8'), ts.ScriptTarget.Latest, true);
let spanish = new Set();
function collectSpanish(node) {
  if (ts.isVariableDeclaration(node) && node.name.getText(translationSource) === 'spanish' && ts.isObjectLiteralExpression(node.initializer)) {
    spanish = new Set(node.initializer.properties.map((entry) => entry.name.text));
  }
  ts.forEachChild(node, collectSpanish);
}
collectSpanish(translationSource);

const allowOriginal = new Set(['English', 'Español', 'PRO', 'PREMIUM', 'SUPERADMIN', 'cp apps/web/.env.example apps/web/.env']);
const missing = new Set();
function check(text, file) {
  if (/[A-Za-zÁ-ÿ]/.test(text) && !spanish.has(text) && !allowOriginal.has(text)) missing.add(`${file}: ${text}`);
}

for (const file of files) {
  const content = fs.readFileSync(path.join(root, file), 'utf8');
  // Login and Cognito are outside the user-preferences localization scope.
  const checked = file === 'src/App.tsx' ? content.slice(content.indexOf('function AuthenticatedApp({')) : content;
  const source = ts.createSourceFile(file, checked, ts.ScriptTarget.Latest, true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  function visit(node) {
    if (ts.isCallExpression(node) && node.expression.getText(source) === 't' && node.arguments.length > 0 &&
      ts.isStringLiteral(node.arguments[0])) check(node.arguments[0].text, file);
    if (ts.isPropertyAssignment(node) && ['message', 'label'].includes(node.name.getText(source)) &&
      ts.isStringLiteral(node.initializer)) check(node.initializer.text, file);
    if (ts.isPropertyAssignment(node) && ts.isStringLiteral(node.initializer) &&
      node.parent?.parent && ts.isVariableDeclaration(node.parent.parent) &&
      ['METRIC_LABELS', 'DISEASE_NAMES', 'DISEASE_NOTICES', 'STATUS_LABELS', 'SEVERITIES', 'RISK_LABELS', 'LEVEL_LABELS', 'MISSING_LABELS'].includes(node.parent.parent.name.getText(source))) check(node.initializer.text, file);
    if (ts.isBinaryExpression(node) && node.left.getText(source).startsWith('errors.') &&
      ts.isStringLiteral(node.right)) check(node.right.text, file);
    if (ts.isJsxText(node)) check(node.text.replace(/\s+/g, ' ').trim(), file);
    ts.forEachChild(node, visit);
  }
  visit(source);
}

if (missing.size) {
  console.error('Missing Spanish translations:\n' + [...missing].sort().join('\n'));
  process.exitCode = 1;
} else {
  console.log('Spanish translations cover the current frontend text.');
}
