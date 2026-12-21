param(
    [Parameter(Mandatory)][string]$VerifiedExe,
    [Parameter(Mandatory)][string]$OutputDirectory,
    [Parameter(Mandatory)][string]$MakeNsis
)
$ErrorActionPreference = 'Stop'
$app = (Resolve-Path -LiteralPath $VerifiedExe).Path
$compiler = (Resolve-Path -LiteralPath $MakeNsis).Path
$out = New-Item -ItemType Directory -Path $OutputDirectory -Force
& $app --verify-preview
if ($LASTEXITCODE) { throw 'The packaged binary did not pass offline smoke tests.' }
$portable = Join-Path $out.FullName 'NTK-API-Tester-Windows-x64-Portable'
$zip = Join-Path $out.FullName 'NTK-API-Tester-Windows-x64-Portable.zip'
$setup = Join-Path $out.FullName 'NTK-API-Tester-Windows-x64-Setup.exe'
foreach ($path in @($portable,$zip,$setup)) {
    if (Test-Path -LiteralPath $path) { throw 'Choose a fresh output folder.' }
}
New-Item -ItemType Directory -Path $portable | Out-Null
Copy-Item -LiteralPath $app -Destination (Join-Path $portable 'NTK API Tester.exe')
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'portable-readme.txt') -Destination (Join-Path $portable 'README.txt')
New-Item -ItemType File -Path (Join-Path $portable 'portable.flag') | Out-Null
Compress-Archive -LiteralPath $portable -DestinationPath $zip
& $compiler "/DAPPFILE=$app" "/DOUTFILE=$setup" (Join-Path $PSScriptRoot 'installer.nsi')
if ($LASTEXITCODE -or !(Test-Path -LiteralPath $setup -PathType Leaf)) { throw 'Installer compilation failed.' }
Get-FileHash -LiteralPath $zip,$setup -Algorithm SHA256
