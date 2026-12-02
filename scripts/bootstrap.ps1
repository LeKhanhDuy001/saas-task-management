# PowerShell script that generates real project boilerplate using official CLIs.
# Run from the repository root: powershell.exe -ExecutionPolicy Bypass -File .\scripts\bootstrap.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

function Check-Exit([string] $task) {
    if ($LASTEXITCODE -ne 0) { throw "Failed: $task (exit code $LASTEXITCODE)." }
}
function New-KeepDir([string] $path) {
    New-Item -ItemType Directory -Force -Path $path | Out-Null
    $keep = Join-Path $path '.gitkeep'
    if (-not (Test-Path $keep)) { New-Item -ItemType File -Path $keep | Out-Null }
}
function New-ExampleEnv([string] $path, [string] $content) {
    if (-not (Test-Path $path)) { Set-Content -Path $path -Value $content -Encoding UTF8 }
}

if (-not (Get-Command 'node.exe' -ErrorAction SilentlyContinue)) { throw 'Install Node.js LTS first (README section 2).' }
if (-not (Get-Command 'npm.cmd' -ErrorAction SilentlyContinue)) { throw 'npm.cmd not found. Reopen terminal after installing Node.js.' }
if (-not (Get-Command 'npx.cmd' -ErrorAction SilentlyContinue)) { throw 'npx.cmd not found. Reopen terminal after installing Node.js.' }

Push-Location $root
try {
    Write-Host '1/4 Bootstrapping Frontend React + Vite...' -ForegroundColor Cyan
    if (Test-Path './frontend/package.json') {
        Write-Host 'Skipping frontend: package.json already exists.'
    } elseif (Test-Path './frontend') {
        throw 'frontend/ already exists without package.json. Move it aside, then rerun. No files were deleted.'
    } else {
        & npm.cmd create vite@latest frontend -- --template react-ts
        Check-Exit 'create Vite frontend'
        Push-Location frontend
        try { & npm.cmd install; Check-Exit 'install frontend dependencies' } finally { Pop-Location }
    }

    Write-Host '2/4 Bootstrapping Backend NestJS...' -ForegroundColor Cyan
    if (Test-Path './backend/package.json') {
        Write-Host 'Skipping backend: package.json already exists.'
    } elseif (Test-Path './backend') {
        throw 'backend/ already exists without package.json. Move it aside, then rerun. No files were deleted.'
    } else {
        & npx.cmd --yes '@nestjs/cli' new backend --skip-git --package-manager npm
        Check-Exit 'create NestJS backend'
    }

    Write-Host '3/4 Creating modules and support folders...' -ForegroundColor Cyan
    $frontendPaths = @('app', 'components/ui', 'services', 'hooks', 'lib', 'mocks', 'types', 'assets')
    $frontendFeatures = @('auth', 'workspaces', 'boards', 'lists', 'cards', 'checklists', 'labels', 'comments', 'dashboard', 'billing', 'attachments')
    foreach ($folder in $frontendPaths) { New-KeepDir (Join-Path $root "frontend/src/$folder") }
    foreach ($folder in $frontendFeatures) { New-KeepDir (Join-Path $root "frontend/src/features/$folder") }

    $backendPaths = @('common/guards', 'common/decorators', 'common/filters', 'common/pipes', 'config', 'database', 'integrations/stripe', 'integrations/s3', 'integrations/ses', 'integrations/redis')
    $backendModules = @('auth', 'users', 'workspaces', 'workspace-members', 'boards', 'lists', 'cards', 'card-members', 'labels', 'checklists', 'comments', 'attachments', 'dashboard', 'plans', 'subscriptions', 'invoices', 'payments', 'stripe-webhooks')
    foreach ($folder in $backendPaths) { New-KeepDir (Join-Path $root "backend/src/$folder") }
    foreach ($folder in $backendModules) { New-KeepDir (Join-Path $root "backend/src/modules/$folder") }

    New-ExampleEnv './frontend/.env.example' "VITE_API_BASE_URL=/api/v1`nVITE_USE_MOCKS=true`n"
    New-ExampleEnv './backend/.env.example' "DATABASE_URL=postgresql://taskapp:taskapp_local_only@localhost:5432/saas_task?schema=public`nREDIS_URL=redis://localhost:6379`nJWT_ACCESS_SECRET=replace_for_local_only`nJWT_REFRESH_SECRET=replace_for_local_only_too`nSTRIPE_SECRET_KEY=replace_with_stripe_test_key`nSTRIPE_WEBHOOK_SECRET=replace_with_stripe_test_webhook_secret`nAWS_REGION=us-east-1`nS3_BUCKET_NAME=replace_when_configured`n"
    $fixture = Join-Path $root 'docs/contracts/mock-data.json'
    $fixtureDest = Join-Path $root 'frontend/src/mocks/fixtures.json'
    if ((Test-Path $fixture) -and -not (Test-Path $fixtureDest)) { Copy-Item $fixture $fixtureDest }

    Write-Host '4/4 Finished. NEXT:' -ForegroundColor Green
    Write-Host '  docker compose up -d'
    Write-Host '  cd backend; npm.cmd run start:dev   # port 3000'
    Write-Host '  cd frontend; npm.cmd run dev       # port 5173'
    Write-Host '  Follow README sections 5-6 to install Tailwind, shadcn, Prisma, Stripe.'
    Write-Host '  No AWS resources were created.'
} finally {
    Pop-Location
}
