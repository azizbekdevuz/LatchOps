param([string]$Name = 'LatchOps-local-submission.zip')

$ErrorActionPreference = 'Stop'
if ($Name -notmatch '^LatchOps-[A-Za-z0-9-]+\.zip$') { throw 'Use a LatchOps ZIP filename.' }
$root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
& git -C $root diff --quiet --
if ($LASTEXITCODE -ne 0) { throw 'Commit or discard tracked working tree changes before packaging.' }
& git -C $root diff --cached --quiet --
if ($LASTEXITCODE -ne 0) { throw 'Commit staged changes before packaging.' }
$output = Join-Path $PSScriptRoot $Name
if (Test-Path -LiteralPath $output) { throw "Package already exists: $output" }
$listing = & node -e "const {execFileSync}=require('node:child_process');const files=execFileSync('git',['-C',process.argv[1],'ls-files','--cached','-z'],{encoding:'utf8'});process.stdout.write(JSON.stringify(files.split(String.fromCharCode(0)).filter(Boolean)));" $root
if ($LASTEXITCODE) { throw 'Could not enumerate package sources.' }
$paths = @($listing | ConvertFrom-Json) | Sort-Object -Unique | Where-Object {
  ($_ -match '^(apps/|packages/|docs/|demos/|branding/|ops/)' -or
    $_ -match '^(README(?:\.en)?\.md|package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|tsconfig\.base\.json|eslint\.config\.mjs|ecosystem\.config\.js|\.npmrc|\.gitignore)$') -and
  $_ -notmatch '(^|/)(node_modules|dist|\.next|\.git|\.codex|\.cursor|\.vercel|\.review-data|test-results|playwright-report)(/|$)|^docs/submission/final/' -and
  ($_ -notmatch '(^|/)\.env' -or $_ -match '(^|/)\.env\.example$') -and
  $_ -notmatch '\.(?:log|db(?:-wal|-shm)?|sqlite(?:3)?(?:-wal|-shm)?|pem|pfx|key|zip)$|(^|/)\.auth-pg\.json$'
}
if (!$paths -or 'README.md' -notin $paths -or 'README.en.md' -notin $paths -or 'apps/web/.env.example' -notin $paths) { throw 'Incomplete source listing.' }
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive = [System.IO.Compression.ZipFile]::Open($output, 'Create')
try {
  foreach ($path in $paths) {
    if ($path -match '(^|/)\.\.(/|$)|[\x00-\x1F]' -or [IO.Path]::IsPathRooted($path)) { throw "Invalid package path: $path" }
    $source = Join-Path $root $path
    if (!(Test-Path -LiteralPath $source -PathType Leaf)) { continue }
    if ((Get-Item -LiteralPath $source -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Unexpected link: $path" }
    [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $source, $path)
  }
} finally {
  $archive.Dispose()
}
$verified = [System.IO.Compression.ZipFile]::OpenRead($output)
try {
  foreach ($entry in $verified.Entries) {
    $stream = $entry.Open()
    try { $archivedHash = (Get-FileHash -InputStream $stream).Hash }
    finally { $stream.Dispose() }
    if ($archivedHash -ne (Get-FileHash -LiteralPath (Join-Path $root $entry.FullName)).Hash) {
      throw "ZIP verification failed for $($entry.FullName)"
    }
  }
  Write-Output "Verified $($verified.Entries.Count) archived files."
} finally {
  $verified.Dispose()
}
Get-FileHash -LiteralPath $output
