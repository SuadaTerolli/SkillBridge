param(
    [string] $ProjectId = "tidal-repeater-492414-t1",
    [string] $Region = "europe-west1",
    [string] $Repository = "skillbridge-final",
    [string] $BackendService = "skillbridge-api",
    [string] $FrontendService = "skillbridge",
    [string] $SuperadminEmail = "skillbridge.projekt@gmail.com"
)

$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$BackendDir = Join-Path $Root "SkillBridgeBackend"
$FrontendDir = Join-Path $Root "frontend"
$BackendEnvPath = Join-Path $BackendDir ".env"
$FrontendEnvPath = Join-Path $FrontendDir ".env"
$GCloud = Join-Path $env:LOCALAPPDATA "Google\Cloud SDK\google-cloud-sdk\bin\gcloud.cmd"

function Read-DotEnv([string] $Path) {
    if (!(Test-Path $Path)) {
        throw "Missing env file: $Path"
    }

    $map = @{}
    foreach ($rawLine in Get-Content -LiteralPath $Path) {
        $line = $rawLine.Trim()
        if (!$line -or $line.StartsWith("#")) { continue }
        $equals = $line.IndexOf("=")
        if ($equals -lt 1) { continue }

        $key = $line.Substring(0, $equals).Trim()
        $value = $line.Substring($equals + 1).Trim()

        if (
            ($value.Length -ge 2) -and
            (($value.StartsWith('"') -and $value.EndsWith('"')) -or
             ($value.StartsWith("'") -and $value.EndsWith("'")))
        ) {
            $value = $value.Substring(1, $value.Length - 2)
        }

        $map[$key] = $value
    }
    return $map
}

function Require-Key($Map, [string] $Key, [string] $Source) {
    if (!$Map.ContainsKey($Key) -or [string]::IsNullOrWhiteSpace($Map[$Key])) {
        throw "Missing required key $Key in $Source"
    }
}

function Yaml-Escape([string] $Value) {
    if ($null -eq $Value) { return '""' }
    return '"' + $Value.Replace('\', '\\').Replace('"', '\"') + '"'
}

function Write-Backend-Env-File($BackendEnv, [string] $FrontendUrl) {
    $path = Join-Path ([System.IO.Path]::GetTempPath()) ("skillbridge-backend-env-" + [Guid]::NewGuid().ToString("N") + ".yaml")

    $envForCloudRun = [ordered]@{
        DB_URL = $BackendEnv["DB_URL"]
        DB_USERNAME = $BackendEnv["DB_USERNAME"]
        DB_PASSWORD = $BackendEnv["DB_PASSWORD"]
        SUPABASE_URL = $BackendEnv["SUPABASE_URL"]
        SUPABASE_SERVICE_ROLE_KEY = $BackendEnv["SUPABASE_SERVICE_ROLE_KEY"]
        SUPABASE_JWT_SECRET = $BackendEnv["SUPABASE_JWT_SECRET"]
        OPENAI_API_KEY = $BackendEnv["OPENAI_API_KEY"]
        OPENAI_MODEL = "gpt-4o-mini"
        GOOGLE_MAPS_API_KEY = $BackendEnv["GOOGLE_MAPS_API_KEY"]
        PAYPAL_CLIENT_ID = $BackendEnv["PAYPAL_CLIENT_ID"]
        PAYPAL_CLIENT_SECRET = $BackendEnv["PAYPAL_CLIENT_SECRET"]
        PAYPAL_MODE = "sandbox"
        PAYPAL_WEBHOOK_ID = $BackendEnv["PAYPAL_WEBHOOK_ID"]
        MAIL_USERNAME = $BackendEnv["MAIL_USERNAME"]
        MAIL_PASSWORD = $BackendEnv["MAIL_PASSWORD"]
        APP_EMAIL_ENABLED = "true"
        APP_SECURITY_ENCRYPTION_KEY = $BackendEnv["APP_SECURITY_ENCRYPTION_KEY"]
        FRONTEND_URL = $FrontendUrl
        SIGNUP_ALLOW_SKIP_PAYMENT = "false"
        SPRING_JPA_HIBERNATE_DDL_AUTO = "update"
        SPRING_MAIL_PROPERTIES_MAIL_DEBUG = "false"
        SPRINGDOC_API_DOCS_ENABLED = "false"
        SPRINGDOC_SWAGGER_UI_ENABLED = "false"
        GOOGLE_PLAY_SERVICE_ACCOUNT_PATH = $BackendEnv["GOOGLE_PLAY_SERVICE_ACCOUNT_PATH"]
        GOOGLE_PLAY_PACKAGE_NAME = $BackendEnv["GOOGLE_PLAY_PACKAGE_NAME"]
    }

    $lines = foreach ($entry in $envForCloudRun.GetEnumerator()) {
        "$($entry.Key): $(Yaml-Escape $entry.Value)"
    }
    Set-Content -LiteralPath $path -Value $lines -Encoding UTF8
    return $path
}

function Service-Url([string] $ServiceName) {
    & $GCloud run services describe $ServiceName `
        --project $ProjectId `
        --region $Region `
        --format "value(status.url)"
}

if (!(Test-Path $GCloud)) {
    throw "gcloud was not found at $GCloud"
}

$backendEnv = Read-DotEnv $BackendEnvPath
$frontendEnv = Read-DotEnv $FrontendEnvPath

foreach ($key in @(
    "DB_URL",
    "DB_USERNAME",
    "DB_PASSWORD",
    "SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
    "SUPABASE_JWT_SECRET",
    "OPENAI_API_KEY",
    "GOOGLE_MAPS_API_KEY",
    "PAYPAL_CLIENT_ID",
    "PAYPAL_CLIENT_SECRET",
    "MAIL_USERNAME",
    "MAIL_PASSWORD",
    "APP_SECURITY_ENCRYPTION_KEY"
)) {
    Require-Key $backendEnv $key $BackendEnvPath
}
foreach ($key in @(
    "EXPO_PUBLIC_SUPABASE_URL",
    "EXPO_PUBLIC_SUPABASE_ANON_KEY",
    "EXPO_PUBLIC_GOOGLE_MAPS_API_KEY"
)) {
    Require-Key $frontendEnv $key $FrontendEnvPath
}

Write-Host "Using project $ProjectId / region $Region"
& $GCloud config set project $ProjectId | Out-Null

$repoName = & $GCloud artifacts repositories list `
    --project $ProjectId `
    --location $Region `
    --filter "name:$Repository" `
    --format "value(name)"
if (!$repoName) {
    Write-Host "Creating Artifact Registry repository $Repository"
    & $GCloud artifacts repositories create $Repository `
        --project $ProjectId `
        --repository-format docker `
        --location $Region `
        --description "SkillBridge final Cloud Run images"
}

$backendImage = "$Region-docker.pkg.dev/$ProjectId/$Repository/backend:latest"
$frontendImage = "$Region-docker.pkg.dev/$ProjectId/$Repository/frontend:latest"

Write-Host "Building backend image"
Push-Location $BackendDir
try {
    & $GCloud builds submit . --project $ProjectId --tag $backendImage
}
finally {
    Pop-Location
}

$placeholderFrontendUrl = "https://placeholder-final-frontend.run.app"
$backendEnvFile = Write-Backend-Env-File $backendEnv $placeholderFrontendUrl
try {
    Write-Host "Deploying backend service $BackendService"
    & $GCloud run deploy $BackendService `
        --project $ProjectId `
        --region $Region `
        --image $backendImage `
        --platform managed `
        --allow-unauthenticated `
        --port 8080 `
        --memory 1Gi `
        --cpu 1 `
        --timeout 300 `
        --env-vars-file $backendEnvFile
}
finally {
    Remove-Item -LiteralPath $backendEnvFile -Force -ErrorAction SilentlyContinue
}

$backendUrl = (Service-Url $BackendService).Trim()
if (!$backendUrl) {
    throw "Could not resolve backend URL after deploy."
}
Write-Host "Backend URL: $backendUrl"

Write-Host "Building frontend image with final backend URL baked in"
Push-Location $FrontendDir
try {
    & $GCloud builds submit . `
        --project $ProjectId `
        --config cloudbuild.yaml `
        --substitutions "_IMAGE=$frontendImage,_API_URL=$backendUrl,_WEB_URL=https://placeholder-final-frontend.run.app,_SUPABASE_URL=$($frontendEnv["EXPO_PUBLIC_SUPABASE_URL"]),_SUPABASE_ANON_KEY=$($frontendEnv["EXPO_PUBLIC_SUPABASE_ANON_KEY"]),_GOOGLE_MAPS_API_KEY=$($frontendEnv["EXPO_PUBLIC_GOOGLE_MAPS_API_KEY"]),_SUPERADMIN_EMAIL=$SuperadminEmail"
}
finally {
    Pop-Location
}

Write-Host "Deploying frontend service $FrontendService"
& $GCloud run deploy $FrontendService `
    --project $ProjectId `
    --region $Region `
    --image $frontendImage `
    --platform managed `
    --allow-unauthenticated `
    --port 8080 `
    --memory 512Mi `
    --cpu 1

$frontendUrl = (Service-Url $FrontendService).Trim()
if (!$frontendUrl) {
    throw "Could not resolve frontend URL after deploy."
}
Write-Host "Frontend URL: $frontendUrl"

Write-Host "Rebuilding frontend image with final frontend URL baked in"
Push-Location $FrontendDir
try {
    & $GCloud builds submit . `
        --project $ProjectId `
        --config cloudbuild.yaml `
        --substitutions "_IMAGE=$frontendImage,_API_URL=$backendUrl,_WEB_URL=$frontendUrl,_SUPABASE_URL=$($frontendEnv["EXPO_PUBLIC_SUPABASE_URL"]),_SUPABASE_ANON_KEY=$($frontendEnv["EXPO_PUBLIC_SUPABASE_ANON_KEY"]),_GOOGLE_MAPS_API_KEY=$($frontendEnv["EXPO_PUBLIC_GOOGLE_MAPS_API_KEY"]),_SUPERADMIN_EMAIL=$SuperadminEmail"
}
finally {
    Pop-Location
}

Write-Host "Redeploying frontend with final baked URLs"
& $GCloud run deploy $FrontendService `
    --project $ProjectId `
    --region $Region `
    --image $frontendImage `
    --platform managed `
    --allow-unauthenticated `
    --port 8080 `
    --memory 512Mi `
    --cpu 1

$backendEnvFile = Write-Backend-Env-File $backendEnv $frontendUrl
try {
    Write-Host "Updating backend FRONTEND_URL to final frontend URL"
    & $GCloud run services update $BackendService `
        --project $ProjectId `
        --region $Region `
        --env-vars-file $backendEnvFile
}
finally {
    Remove-Item -LiteralPath $backendEnvFile -Force -ErrorAction SilentlyContinue
}

Write-Host ""
Write-Host "Final deployment URLs"
Write-Host "Backend:  $backendUrl"
Write-Host "Frontend: $frontendUrl"
Write-Host ""
Write-Host "Supabase Site URL should be:"
Write-Host $frontendUrl
Write-Host ""
Write-Host "Supabase Redirect URLs should include:"
Write-Host "$frontendUrl/auth/callback"
Write-Host "$frontendUrl/auth/reset-password"
