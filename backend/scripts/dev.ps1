$ErrorActionPreference = "Stop"

$backendDir = Split-Path -Parent (Split-Path -Parent $PSCommandPath)
Set-Location $backendDir

$python = $null
foreach ($environmentName in @(".venv", "venv")) {
    $candidate = Join-Path $backendDir "$environmentName\Scripts\python.exe"
    if (Test-Path $candidate) {
        $python = $candidate
        break
    }
}
if (-not $python) {
    throw "Backend virtual environment not found in .venv or venv"
}

$worker = Start-Process `
    -FilePath $python `
    -ArgumentList "-m", "app.workers.caption_worker" `
    -WorkingDirectory $backendDir `
    -NoNewWindow `
    -PassThru

try {
    & $python -m uvicorn app.main:app --reload --port 8000
}
finally {
    if ($worker -and -not $worker.HasExited) {
        Write-Host "Stopping caption worker (PID $($worker.Id))..."
        Stop-Process -Id $worker.Id
        $worker.WaitForExit()
    }
}
