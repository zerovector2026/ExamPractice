$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $projectRoot

$docker = 'C:\Program Files\Docker\Docker\resources\bin\docker.exe'
if (-not (Test-Path $docker)) {
    $dockerCommand = Get-Command docker -ErrorAction SilentlyContinue
    if ($dockerCommand) { $docker = $dockerCommand.Source }
}
if (-not (Test-Path $docker)) { throw '未找到 Docker CLI。请安装并启动 Docker Desktop。' }
$dockerBin = Split-Path -Parent $docker
$env:PATH = "$dockerBin;$env:PATH"
& $docker info --format '{{.ServerVersion}}' *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Host 'Docker Desktop 引擎尚未就绪，或当前 Windows 账户没有 docker-users 权限。' -ForegroundColor Yellow
    Write-Host '请启动 Docker Desktop；如仍报权限错误，请由管理员将此账户加入 docker-users 后注销并重新登录。'
    exit 1
}

$envLines = if (Test-Path '.env') { @(Get-Content -LiteralPath '.env') } else { @() }
$rootEntry = $envLines | Where-Object { $_ -match '^ROOT_INITIAL_PASSWORD=' } | Select-Object -First 1
$keyEntry = $envLines | Where-Object { $_ -match '^API_KEY_ENCRYPTION_KEY=' } | Select-Object -First 1
$rootPassword = if ($rootEntry) { ($rootEntry -split '=', 2)[1] } else { '' }
$encryptionKey = if ($keyEntry) { ($keyEntry -split '=', 2)[1] } else { '' }
$rng = $null
$generatedPassword = $false

if (-not $rootPassword -or $rootPassword -match '^generate-with-') {
    $randomBytes = New-Object byte[] 32
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    $rng.GetBytes($randomBytes)
    $rootPassword = [Convert]::ToBase64String($randomBytes).TrimEnd('=').Replace('+','-').Replace('/','_').Substring(0, 24)
    $generatedPassword = $true
    $envLines = @($envLines | Where-Object { $_ -notmatch '^ROOT_INITIAL_PASSWORD=' })
    $envLines += "ROOT_INITIAL_PASSWORD=$rootPassword"
}

if (-not $encryptionKey -or $encryptionKey -match '^generate-with-') {
    $keyBytes = New-Object byte[] 32
    if (-not $rng) { $rng = [Security.Cryptography.RandomNumberGenerator]::Create() }
    $rng.GetBytes($keyBytes)
    $encryptionKey = [Convert]::ToBase64String($keyBytes).TrimEnd('=').Replace('+','-').Replace('/','_')
    while (($encryptionKey.Length % 4) -ne 0) { $encryptionKey += '=' }
    $envLines = @($envLines | Where-Object { $_ -notmatch '^API_KEY_ENCRYPTION_KEY=' })
    $envLines += "API_KEY_ENCRYPTION_KEY=$encryptionKey"
}
if ($rng) { $rng.Dispose() }

if (-not ($envLines | Where-Object { $_ -match '^DATA_DIR=' })) { $envLines += 'DATA_DIR=./data' }
if (-not ($envLines | Where-Object { $_ -match '^APP_PORT=' })) { $envLines += 'APP_PORT=8080' }
if (-not ($envLines | Where-Object { $_ -match '^COOKIE_SECURE=' })) { $envLines += 'COOKIE_SECURE=false' }
Set-Content -LiteralPath '.env' -Value $envLines -Encoding ascii

if ($generatedPassword) {
    Write-Host ''
    Write-Host '首次 root 登录信息（请立即保存；此密码不会再次显示）：' -ForegroundColor Cyan
    Write-Host '用户名: root'
    Write-Host "初始密码: $rootPassword"
    Write-Host ''
}

New-Item -ItemType Directory -Force 'data' | Out-Null
& $docker compose up --build -d --wait --wait-timeout 120
if ($LASTEXITCODE -ne 0) { throw '启动失败。请检查上面的 Docker Compose 输出。' }
Write-Host '刷题网站已启动：http://localhost:8080' -ForegroundColor Green
