param(
  [Parameter(Mandatory)]
  [ValidateSet('Provision', 'Import', 'Export', 'Verify', 'Rehearse', 'Start')]
  [string] $Action,
  [ValidateSet('creasecraft', 'creasecraft_rehearsal')]
  [string] $Database = 'creasecraft',
  [ValidateRange(1, 65535)]
  [int] $Port = 8787,
  [string] $Source,
  [string] $Destination,
  [string] $ReleaseRoot
)

$ErrorActionPreference = 'Stop'
$localRoot = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Creasecraft'
$databaseRoot = Join-Path $localRoot 'local-postgres'
$settingsPath = Join-Path $databaseRoot 'settings.json'

function New-DatabasePassword {
  $random = [byte[]]::new(32)
  $generator = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try { $generator.GetBytes($random) } finally { $generator.Dispose() }
  return ([BitConverter]::ToString($random)).Replace('-', '').ToLowerInvariant()
}

function Protect-DatabasePassword([string] $Password) {
  return ConvertFrom-SecureString (ConvertTo-SecureString -String $Password -AsPlainText -Force)
}

function Read-DatabasePassword([string] $ProtectedPassword) {
  return [System.Net.NetworkCredential]::new('', (ConvertTo-SecureString $ProtectedPassword)).Password
}

function Start-Database($Settings) {
  $control = Join-Path $Settings.bin 'pg_ctl.exe'
  & $control status -D $Settings.data *> $null
  if ($LASTEXITCODE -eq 0) { return }
  & $control start -D $Settings.data -l (Join-Path $databaseRoot 'postgres.log') -w
  if ($LASTEXITCODE -ne 0) { throw 'The dedicated PostgreSQL server did not start.' }
}

if ($Action -eq 'Provision' -and -not (Test-Path -LiteralPath $settingsPath)) {
  if (Test-Path -LiteralPath $databaseRoot) {
    throw 'The dedicated database directory exists without settings. Preserve it and review the initialization logs.'
  }
  $bin = Join-Path $env:ProgramFiles 'PostgreSQL\18\bin'
  $init = Join-Path $bin 'initdb.exe'
  if (-not (Test-Path -LiteralPath $init -PathType Leaf)) { throw 'PostgreSQL 18 is required for local provisioning.' }
  $null = New-Item -Path $databaseRoot -ItemType Directory
  $data = Join-Path $databaseRoot 'data'
  $portProbe = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
  $portProbe.Start()
  $databasePort = $portProbe.LocalEndpoint.Port
  $portProbe.Stop()
  $adminPassword = New-DatabasePassword
  $appPassword = New-DatabasePassword
  $passwordFile = Join-Path $databaseRoot 'init-password'
  $settings = [pscustomobject] @{
    bin = $bin
    data = $data
    port = $databasePort
    adminPassword = Protect-DatabasePassword $adminPassword
    appPassword = Protect-DatabasePassword $appPassword
  }
  try {
    Set-Content -LiteralPath $passwordFile -Value $adminPassword -NoNewline -Encoding ascii
    & $init -D $data -U creasecraft_admin -A scram-sha-256 --pwfile=$passwordFile --encoding=UTF8 --locale=C
    if ($LASTEXITCODE -ne 0) { throw 'The dedicated PostgreSQL cluster could not be initialized.' }
  } finally {
    if (Test-Path -LiteralPath $passwordFile) { Remove-Item -LiteralPath $passwordFile }
  }
  Add-Content -LiteralPath (Join-Path $data 'postgresql.conf') -Encoding ascii -Value @(
    "listen_addresses = '127.0.0.1'",
    "port = $databasePort"
  )
  Start-Database $settings
  $oldPassword = $env:PGPASSWORD
  try {
    $env:PGPASSWORD = $adminPassword
    @(
      "CREATE ROLE creasecraft_app LOGIN PASSWORD '$appPassword';",
      'CREATE DATABASE creasecraft OWNER creasecraft_app;',
      'CREATE DATABASE creasecraft_rehearsal OWNER creasecraft_app;'
    ) | & (Join-Path $bin 'psql.exe') -X -w -q --host 127.0.0.1 --port $databasePort --username creasecraft_admin --dbname postgres --set ON_ERROR_STOP=1
    if ($LASTEXITCODE -ne 0) { throw 'The Creasecraft databases and app role could not be created.' }
  } finally {
    [Environment]::SetEnvironmentVariable('PGPASSWORD', $oldPassword, 'Process')
  }
  $settings | ConvertTo-Json | Set-Content -LiteralPath $settingsPath -Encoding utf8
}

if (-not (Test-Path -LiteralPath $settingsPath -PathType Leaf)) { throw 'Run local provisioning first.' }
$settings = Get-Content -LiteralPath $settingsPath -Raw | ConvertFrom-Json
Start-Database $settings
if ($Action -eq 'Provision') {
  Write-Output "Dedicated PostgreSQL is ready on 127.0.0.1:$($settings.port)."
  return
}

if ($ReleaseRoot) {
  $platform = Join-Path (Resolve-Path -LiteralPath $ReleaseRoot).Path 'packages\platform'
} else {
  $platform = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
}
$node = (Get-Command node.exe -ErrorAction Stop).Source
$originalDatabaseUrl = $env:DATABASE_URL
$originalPort = $env:CREASECRAFT_PORT
$originalHost = $env:CREASECRAFT_HOST
$originalSecure = $env:CREASECRAFT_SECURE_COOKIES
try {
  $password = Read-DatabasePassword $settings.appPassword
  $env:DATABASE_URL = "postgresql://creasecraft_app:${password}@127.0.0.1:$($settings.port)/$Database"
  $env:CREASECRAFT_PORT = "$Port"
  $env:CREASECRAFT_HOST = '127.0.0.1'
  $env:CREASECRAFT_SECURE_COOKIES = if ($originalSecure -eq '1') { '1' } else { '0' }
  Push-Location -LiteralPath $platform
  try {
    if ($Action -eq 'Import') {
      if (-not $Source) { throw 'Pass the verified snapshot directory with -Source.' }
      & $node 'scripts/import-online.mjs' $Source
      if ($LASTEXITCODE -ne 0) { throw 'The league snapshot import failed.' }
    } elseif ($Action -eq 'Export') {
      if (-not $Destination) { throw 'Pass a new rollback directory with -Destination.' }
      & $node 'scripts/export-online.mjs' $Destination
      if ($LASTEXITCODE -ne 0) { throw 'The PostgreSQL snapshot export failed.' }
    } elseif ($Action -eq 'Rehearse') {
      if ($Database -ne 'creasecraft_rehearsal') { throw 'Rehearsal requires the dedicated rehearsal database.' }
      $previousTestUrl = $env:CREASECRAFT_TEST_DATABASE_URL
      try {
        $env:CREASECRAFT_TEST_DATABASE_URL = $env:DATABASE_URL
        & $node --test 'test/migration.test.mjs'
        if ($LASTEXITCODE -ne 0) { throw 'The native PostgreSQL cutover rehearsal failed.' }
      } finally {
        [Environment]::SetEnvironmentVariable('CREASECRAFT_TEST_DATABASE_URL', $previousTestUrl, 'Process')
      }
    } elseif ($Action -eq 'Verify') {
      @'
import pg from 'pg';
const client = new pg.Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
await client.connect();
try {
  const { rows } = await client.query(`
    SELECT kind, count(*)::integer AS count FROM creasecraft_snapshots GROUP BY kind ORDER BY kind
  `);
  console.log(JSON.stringify({ database: process.env.DATABASE_URL.split('/').at(-1), snapshots: rows }));
} finally {
  await client.end();
}
'@ | & $node --input-type=module -
      if ($LASTEXITCODE -ne 0) { throw 'The PostgreSQL snapshot verification failed.' }
    } else {
      $logs = Join-Path $localRoot 'logs'
      if (-not (Test-Path -LiteralPath $logs)) { $null = New-Item -Path $logs -ItemType Directory }
      $timestamp = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
      $process = Start-Process -FilePath $node -ArgumentList @('server/main.mjs') -WorkingDirectory $platform -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput (Join-Path $logs "platform-$Port-$timestamp.log") `
        -RedirectStandardError (Join-Path $logs "platform-$Port-$timestamp-error.log")
      [pscustomobject] @{ pid = $process.Id; port = $Port; database = $Database; platform = $platform } | ConvertTo-Json -Compress
    }
  } finally {
    Pop-Location
  }
} finally {
  [Environment]::SetEnvironmentVariable('DATABASE_URL', $originalDatabaseUrl, 'Process')
  [Environment]::SetEnvironmentVariable('CREASECRAFT_PORT', $originalPort, 'Process')
  [Environment]::SetEnvironmentVariable('CREASECRAFT_HOST', $originalHost, 'Process')
  [Environment]::SetEnvironmentVariable('CREASECRAFT_SECURE_COOKIES', $originalSecure, 'Process')
}
