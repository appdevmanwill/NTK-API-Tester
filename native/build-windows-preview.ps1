param(
    [string]$ToolRoot = (Join-Path $env:LOCALAPPDATA 'NTK-API-Tester-Dev'),
    [string]$CompilerRoot = (Join-Path $ToolRoot 'llvm-mingw-20261215-ucrt-x86_64'),
    [ValidateRange(1, 8)][int]$Jobs = 4
)

$ErrorActionPreference = 'Stop'
$env:RUSTUP_HOME = Join-Path $ToolRoot 'rustup'
$env:CARGO_HOME = Join-Path $ToolRoot 'cargo'
$env:CARGO_TARGET_DIR = Join-Path $ToolRoot 'target'
$rustBin = Join-Path $env:CARGO_HOME 'bin'
$selfBin = Join-Path $env:RUSTUP_HOME 'toolchains/stable-x86_64-pc-windows-gnu/lib/rustlib/x86_64-pc-windows-gnu/bin/self-contained'
$lld = Join-Path (Split-Path $selfBin -Parent) 'rust-lld.exe'
$env:CC_x86_64_pc_windows_gnu = Join-Path $CompilerRoot 'bin/x86_64-w64-mingw32-clang.exe'
$env:AR_x86_64_pc_windows_gnu = Join-Path $CompilerRoot 'bin/llvm-ar.exe'
$cargo = Join-Path $rustBin 'cargo.exe'
foreach ($required in @($cargo, $lld, (Join-Path $selfBin 'dlltool.exe'), $env:CC_x86_64_pc_windows_gnu, $env:AR_x86_64_pc_windows_gnu)) {
    if (!(Test-Path -LiteralPath $required -PathType Leaf)) { throw "Missing preview build tool: $required" }
}
# Use LLVM's import-library tool, with the Rust-supplied GNU runtime below.
$env:PATH = $rustBin + ';' + (Join-Path $CompilerRoot 'bin') + ';' + $selfBin + ';' + $env:PATH
$env:RUSTFLAGS = '-C link-self-contained=yes'
& $cargo test --locked --manifest-path (Join-Path $PSScriptRoot 'core/Cargo.toml')
if ($LASTEXITCODE) { exit $LASTEXITCODE }
& $cargo rustc --locked --manifest-path (Join-Path $PSScriptRoot 'desktop/Cargo.toml') -j $Jobs -- '-C' "linker=$lld" '-C' 'linker-flavor=ld.lld'
exit $LASTEXITCODE
