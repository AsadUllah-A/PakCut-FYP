$ErrorActionPreference = "Stop"

$backendDir = Split-Path -Parent (Split-Path -Parent $PSCommandPath)
Set-Location $backendDir

& ".\venv\Scripts\Activate.ps1"
$worker = Start-Process `
    -FilePath ".\venv\Scripts\python.exe" `
    -ArgumentList "-m", "app.workers.caption_worker" `
    -NoNewWindow `
    -PassThru

try {
    & ".\venv\Scripts\python.exe" -m uvicorn app.main:app --reload --port 8000
}
finally {
    if ($worker -and -not $worker.HasExited) {
        Stop-Process -Id $worker.Id
        $worker.WaitForExit()
    }
}
