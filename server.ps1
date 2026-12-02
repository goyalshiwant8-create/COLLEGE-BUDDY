# Simple zero-dependency HTTP server for College Buddy
param(
    [int]$Port = 5500
)

$listener = New-Object System.Net.HttpListener
$prefix = "http://127.0.0.1:$Port/"
$listener.Prefixes.Add($prefix)

try {
    $listener.Start()
} catch {
    Write-Host "Failed to start listener on $prefix : $_" -ForegroundColor Red
    exit 1
}

Write-Host "==================================================" -ForegroundColor Cyan
Write-Host " College Buddy Local Server Running at:" -ForegroundColor Green
Write-Host " $prefix" -ForegroundColor Yellow
Write-Host "==================================================" -ForegroundColor Cyan
Write-Host "Press Ctrl+C to stop the server.`n"

# Open the browser to the main landing page
Start-Process "http://127.0.0.1:$Port/index.html"

$baseDir = $PSScriptRoot

$mimeTypes = @{
    ".html" = "text/html; charset=utf-8"
    ".css"  = "text/css; charset=utf-8"
    ".js"   = "application/javascript; charset=utf-8"
    ".json" = "application/json; charset=utf-8"
    ".png"  = "image/png"
    ".jpg"  = "image/jpeg"
    ".jpeg" = "image/jpeg"
    ".svg"  = "image/svg+xml"
    ".ico"  = "image/x-icon"
    ".pdf"  = "application/pdf"
}

while ($listener.IsListening) {
    try {
        $context = $listener.GetContext()
        $request = $context.Request
        $response = $context.Response

        $urlPath = $request.Url.LocalPath.TrimStart('/')
        if ([string]::IsNullOrWhiteSpace($urlPath)) {
            $urlPath = "index.html"
        }

        # URL decode
        $urlPath = [System.Uri]::UnescapeDataString($urlPath)

        # SECURITY: Block direct access to .env and .git
        if ($urlPath -match '\.env|\.git') {
            $response.StatusCode = 403
            $bytes = [System.Text.Encoding]::UTF8.GetBytes("403 Forbidden: Direct access to environment files is blocked.")
            $response.OutputStream.Write($bytes, 0, $bytes.Length)
            $response.Close()
            continue
        }

        # Dynamic /env.js endpoint generated from .env
        if ($urlPath -eq 'env.js') {
            $envHash = @{}
            $envPath = Join-Path $baseDir ".env"
            if (Test-Path $envPath) {
                Get-Content $envPath | ForEach-Object {
                    $line = $_.Trim()
                    if ($line -and -not $line.StartsWith("#") -and $line.Contains("=")) {
                        $parts = $line.Split("=", 2)
                        $envHash[$parts[0].Trim()] = $parts[1].Trim().Trim('"', "'")
                    }
                }
            }
            $suUrl = if ($envHash.ContainsKey("SUPABASE_URL")) { $envHash["SUPABASE_URL"] } else { "" }
            $suKey = if ($envHash.ContainsKey("SUPABASE_ANON_KEY")) { $envHash["SUPABASE_ANON_KEY"] } else { "" }
            $envPayload = @{ SUPABASE_URL = $suUrl; SUPABASE_ANON_KEY = $suKey } | ConvertTo-Json -Compress
            $jsContent = "window.__COLLEGE_BUDDY_ENV__ = $envPayload;"
            $response.ContentType = "application/javascript; charset=utf-8"
            $response.Headers.Add("Access-Control-Allow-Origin", "*")
            $response.StatusCode = 200
            $bytes = [System.Text.Encoding]::UTF8.GetBytes($jsContent)
            $response.OutputStream.Write($bytes, 0, $bytes.Length)
            $response.Close()
            continue
        }

        $filePath = Join-Path $baseDir $urlPath

        if (Test-Path $filePath -PathType Leaf) {
            $ext = [System.IO.Path]::GetExtension($filePath).ToLower()
            $mime = if ($mimeTypes.ContainsKey($ext)) { $mimeTypes[$ext] } else { "application/octet-stream" }
            $response.ContentType = $mime

            # Enable CORS
            $response.Headers.Add("Access-Control-Allow-Origin", "*")

            $bytes = [System.IO.File]::ReadAllBytes($filePath)
            $response.ContentLength64 = $bytes.Length
            $response.OutputStream.Write($bytes, 0, $bytes.Length)
            $response.StatusCode = 200
        } else {
            $response.StatusCode = 404
            $notFoundBytes = [System.Text.Encoding]::UTF8.GetBytes("404 Not Found: $urlPath")
            $response.OutputStream.Write($notFoundBytes, 0, $notFoundBytes.Length)
        }
        $response.Close()
    } catch {
        # Catch and continue on client abort
    }
}
