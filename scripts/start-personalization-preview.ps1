param(
  [int]$FrontendPort = 3021,
  [int]$ActivityLabPort = 3070
)

$ErrorActionPreference = "Stop"
$repo = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$frontend = Join-Path $repo "Notch-Demo\frontend"
$python = Join-Path $repo ".venv\Scripts\python.exe"

if (-not (Test-Path -LiteralPath $python)) { throw "Python environment not found: $python" }
if (-not (Test-Path -LiteralPath (Join-Path $frontend "package.json"))) { throw "Frontend package not found: $frontend" }
if (-not (Test-Path -LiteralPath (Join-Path $frontend "node_modules\next\dist\bin\next"))) { throw "Frontend dependencies are missing. Run npm ci in Notch-Demo/frontend." }
if (-not (Test-Path -LiteralPath (Join-Path $frontend "node_modules\lucide-react"))) { throw "lucide-react is missing from the repository frontend dependencies." }

foreach ($port in @($FrontendPort, $ActivityLabPort)) {
  $listeners = @(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue)
  if ($listeners.Count -gt 0) {
    $owners = ($listeners | Select-Object -ExpandProperty OwningProcess -Unique) -join ", "
    throw "Port $port is already in use by process $owners. Inspect it before stopping anything."
  }
}

$labCommand = "`$env:DJANGO_SETTINGS_MODULE='config.settings.dev'; `$env:PYTHONPATH='$repo'; `$env:NOTCH_ACTIVITY_LAB_ALLOWED_ORIGINS='http://127.0.0.1:$FrontendPort,http://localhost:$FrontendPort'; & '$python' scripts\activity_lab.py --port $ActivityLabPort"
$frontendCommand = "`$env:NEXT_PUBLIC_API_MODE='demo'; `$env:NEXT_PUBLIC_NOTCH_PERSONALIZATION_FIXTURE='1'; `$env:NEXT_PUBLIC_NOTCH_ACTIVITY_LAB_URL='http://127.0.0.1:$ActivityLabPort'; npm run dev -- --webpack --hostname 127.0.0.1 --port $FrontendPort"

Start-Process powershell.exe -WorkingDirectory $repo -WindowStyle Normal -ArgumentList @("-NoExit", "-ExecutionPolicy", "Bypass", "-Command", $labCommand) | Out-Null
Start-Process powershell.exe -WorkingDirectory $frontend -WindowStyle Normal -ArgumentList @("-NoExit", "-ExecutionPolicy", "Bypass", "-Command", $frontendCommand) | Out-Null

Write-Host "Activity Lab: http://127.0.0.1:$ActivityLabPort/"
Write-Host "Personalized workspace: http://127.0.0.1:$FrontendPort/student/personalized-learning"
Write-Host "Profile 1: http://127.0.0.1:$FrontendPort/student/personalized-learning?fixtureProfile=1"
Write-Host "Close the two launched PowerShell windows to stop this fixture preview."
