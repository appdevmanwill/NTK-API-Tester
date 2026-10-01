# Immutable source-only review archive; runtime credentials are never copied.
$ErrorActionPreference = 'Stop'
$project = $PSScriptRoot
$stage = Join-Path $project ('.agent-work/final/package-stage-' + [guid]::NewGuid().ToString('N'))
$zipPath = Join-Path $project 'NTK-API-Tester-v1.0-FINAL.zip'
if (Test-Path -LiteralPath $zipPath) { throw 'Review ZIP already exists. Preserve it before rerunning.' }
New-Item -ItemType Directory -Path $stage -Force | Out-Null
$paths = @(
  'package.json', 'package-lock.json', 'tsconfig.base.json', 'playwright.config.ts',
  'README.md', 'REVIEW_HANDOFF.md', 'VERIFY_RESULTS.txt', 'LIVE_TEST_RESULTS_GROQ.md',
  'LIVE_TEST_RESULTS_OPENROUTER.md', 'LIVE_TEST_RESULTS_OPENROUTER_V15.md', 'DEPENDENCY_SECURITY_V13.md',
  'make-final-zip.ps1', 'scripts/scan-review-secrets.cjs', 'scripts/validate-providers.cjs',
  'scripts/local-runtime.cjs', 'scripts/launch-local.cjs', 'scripts/verification-server.cjs', 'scripts/verification-teardown.cjs', 'docs',
  'START-NTK-API-Tester.cmd', 'start-server.cmd', 'start-client.cmd', 'run-server.bat', 'start-vite.js',
  'FINAL_RELEASE_NOTES_v1.0.md', 'SECURITY.md', 'DEPLOYMENT_CREDENTIAL_CLEANUP.md',
  'MULTI_PROVIDER_VALIDATION_V16.md', 'RELEASE_CANDIDATE_V16.md',
  'tests/responsive.spec.ts', 'tests/provider-onboarding.spec.ts', 'tests/manual',
  'packages/shared/package.json', 'packages/shared/tsconfig.json', 'packages/shared/vitest.config.ts', 'packages/shared/src',
  'packages/db/package.json', 'packages/db/tsconfig.json', 'packages/db/drizzle.config.ts', 'packages/db/src',
  'packages/server/package.json', 'packages/server/tsconfig.json', 'packages/server/vitest.config.ts',
  'packages/server/vitest.integration.config.ts', 'packages/server/vitest.migration.config.ts', 'packages/server/src',
  'packages/client/package.json', 'packages/client/tsconfig.json', 'packages/client/vite.config.ts',
  'packages/client/tailwind.config.js', 'packages/client/postcss.config.js', 'packages/client/index.html',
  'packages/client/public', 'packages/client/src'
)
foreach ($relative in $paths) {
  $source = Join-Path $project $relative
  if (-not (Test-Path -LiteralPath $source)) { throw "Required artifact missing: $relative" }
  $destination = Join-Path $stage $relative
  New-Item -ItemType Directory -Path (Split-Path $destination -Parent) -Force | Out-Null
  Copy-Item -LiteralPath $source -Destination $destination -Recurse -Force
}
$forbidden = Get-ChildItem -LiteralPath $stage -Recurse -Force | Where-Object {
  $_.Name -like '.env*' -or $_.Name -eq '.encryption-key' -or
  $_.Name -in @('node_modules','dist','data','.git','.agent-work','.playwright-mcp','.playwright','browser-storage','storage-state','test-results','playwright-report') -or
  $_.Name -match '\.(db|sqlite|sqlite3)(-(wal|shm))?$' -or $_.Extension -eq '.log'
}
if ($forbidden) { throw 'Forbidden runtime or secret-bearing path in staging.' }
& node (Join-Path $project 'scripts/scan-review-secrets.cjs') $stage
if ($LASTEXITCODE -ne 0) { throw 'Staged artifact secret scan failed.' }
Compress-Archive -LiteralPath (Get-ChildItem -LiteralPath $stage -Force).FullName -DestinationPath $zipPath -CompressionLevel Optimal
$hash = (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash
$stage | Set-Content -LiteralPath (Join-Path $project '.agent-work/final/package-stage.path.txt')
Write-Output "ZIP: $zipPath"
Write-Output "SHA256: $hash"
Write-Output "Staging retained: $stage"
