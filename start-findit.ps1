$ErrorActionPreference = 'Stop'

Set-Location -LiteralPath $PSScriptRoot

Write-Host 'Starting FindIt...' -ForegroundColor Cyan
$env:JWT_SECRET = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
$env:SEED_PASSWORD = 'FindItDemo123!'

docker compose up --build -d
if ($LASTEXITCODE -ne 0) { throw 'Docker failed to start.' }

docker compose exec api npm run db:setup
docker compose exec api npm run seed

Write-Host ''
Write-Host 'FindIt is ready at http://localhost:4000' -ForegroundColor Green
Start-Process 'http://localhost:4000'
Write-Host 'Press Enter to close this window.'
Read-Host
