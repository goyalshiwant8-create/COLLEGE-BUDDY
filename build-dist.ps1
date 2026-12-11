# Generates gitignored runtime env.js from .env (or host environment variables)
# and builds a clean static deployment directory (./dist).
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$envPath = Join-Path $root '.env'
$distDir = Join-Path $root 'dist'

$envMap = @{}
if (Test-Path $envPath) {
  Get-Content $envPath | ForEach-Object {
    $line = $_.Trim()
    if ($line -and -not $line.StartsWith('#') -and $line.Contains('=')) {
      $parts = $line.Split('=', 2)
      $envMap[$parts[0].Trim()] = $parts[1].Trim().Trim('"', "'")
    }
  }
}

$supabaseUrl = if ($env:SUPABASE_URL) { $env:SUPABASE_URL } elseif ($envMap.ContainsKey('SUPABASE_URL')) { $envMap['SUPABASE_URL'] } else { '' }
$supabaseAnonKey = if ($env:SUPABASE_ANON_KEY) { $env:SUPABASE_ANON_KEY } elseif ($envMap.ContainsKey('SUPABASE_ANON_KEY')) { $envMap['SUPABASE_ANON_KEY'] } else { '' }

if (-not $supabaseUrl -or -not $supabaseAnonKey) {
  throw 'SUPABASE_URL and SUPABASE_ANON_KEY must be set in .env or environment variables before building.'
}

$envPayload = [ordered]@{
  SUPABASE_URL = $supabaseUrl
  SUPABASE_ANON_KEY = $supabaseAnonKey
} | ConvertTo-Json -Depth 2

$envJsContent = @"
/**
 * College Buddy — Generated Public Runtime Config (from .env; gitignored)
 * Do not commit this file or store secret keys (service_role) here.
 */
if (typeof window !== 'undefined' && !window.__COLLEGE_BUDDY_ENV__) {
    window.__COLLEGE_BUDDY_ENV__ = $envPayload;
}
"@

# Update gitignored root env.js so local file:// opening works too
[System.IO.File]::WriteAllText((Join-Path $root 'env.js'), $envJsContent + "`n", [System.Text.UTF8Encoding]::new($false))

$publicFiles = @(
  'index.html',
  'landing.js',
  'login.html',
  'login.js',
  'student.html',
  'student.js',
  'faculty.html',
  'faculty.js',
  'admin.html',
  'admin.js',
  'neo-brutalist.css',
  'ai-assistant.css',
  'ai-assistant.js',
  'ai-assistant.html',
  'console-ui.js',
  'bird-theme.js',
  'splash-intro.js',
  'manifest.json',
  'env.js',
  'supabase-config.js',
  'auth-guard.js'
)

if (Test-Path $distDir) {
  Remove-Item -Path $distDir -Recurse -Force
}
New-Item -ItemType Directory -Path $distDir | Out-Null

foreach ($file in $publicFiles) {
  $src = Join-Path $root $file
  if (-not (Test-Path $src)) {
    throw "Required public asset missing: $file"
  }
  Copy-Item -Path $src -Destination (Join-Path $distDir $file) -Force
}

Write-Host "Generated env.js from .env and built ./dist ($($publicFiles.Count) files)."
