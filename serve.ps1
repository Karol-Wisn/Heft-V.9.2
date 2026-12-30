# Small local web server for Heft. Only this PC can reach it.
param([int]$Port = 8123, [switch]$NoBrowser)
$root = [IO.Path]::GetFullPath($PSScriptRoot).TrimEnd('\') + '\'
$types = @{ '.html'='text/html; charset=utf-8'; '.js'='text/javascript; charset=utf-8'; '.mjs'='text/javascript; charset=utf-8'; '.css'='text/css; charset=utf-8'; '.png'='image/png'; '.webmanifest'='application/manifest+json' }
$url = "http://localhost:$Port/"
$server = New-Object Net.HttpListener
$server.Prefixes.Add($url)
try { $server.Start() } catch { Write-Host "Heft seems to be running already."; if (-not $NoBrowser) { Start-Process $url }; exit }
Write-Host "Heft is running at $url  Close this window to stop it."
if (-not $NoBrowser) { Start-Process $url }
while ($server.IsListening) {
  $c = $server.GetContext()
  try {
    $p = [Uri]::UnescapeDataString($c.Request.Url.AbsolutePath).TrimStart('/'); if (-not $p) { $p = 'index.html' }
    $f = [IO.Path]::GetFullPath([IO.Path]::Combine($root, $p)); $t = $types[[IO.Path]::GetExtension($f).ToLower()]
    if ($t -and $f.StartsWith($root, 'OrdinalIgnoreCase') -and [IO.File]::Exists($f)) {
      $b = [IO.File]::ReadAllBytes($f); $c.Response.ContentType = $t; $c.Response.Headers['Cache-Control'] = 'no-cache'
      $c.Response.ContentLength64 = $b.Length; $c.Response.OutputStream.Write($b, 0, $b.Length)
    } else { $c.Response.StatusCode = 404 }
  } catch { } finally { try { $c.Response.Close() } catch { } }
}
