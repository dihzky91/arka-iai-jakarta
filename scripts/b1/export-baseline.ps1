param([Parameter(Mandatory)][string]$ArtifactDirectory)

$ErrorActionPreference = 'Stop'
$baseline = '91ab62130f20a53ecc6edb4922f3a55eed03e89b'
$encoding = [Text.UTF8Encoding]::new($false)
$directory = (New-Item -ItemType Directory -Force $ArtifactDirectory).FullName
# Preserve the Windows PowerShell export used at staging bootstrap.
$source = git show "$($baseline):src/server/db/schema.ts"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
$sourcePath = Join-Path $directory 'main-schema.ts'
[IO.File]::WriteAllLines($sourcePath, [string[]]$source, $encoding)
$relativeSource = (Resolve-Path -LiteralPath $sourcePath -Relative).Replace('\', '/')
$sql = node node_modules/drizzle-kit/bin.cjs export --dialect postgresql --schema $relativeSource
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
[IO.File]::WriteAllLines((Join-Path $directory 'baseline.sql'), [string[]]$sql, $encoding)
node scripts/b1/rehearsal.cjs baseline $directory
exit $LASTEXITCODE
