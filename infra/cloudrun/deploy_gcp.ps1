<#
.SYNOPSIS
    Deploys FleetIQ Backend (FastAPI) and Frontend (Next.js) to Google Cloud Run (scale-to-zero)
    connected to a Neon Free-Tier PostgreSQL + PostGIS database.

.NOTES
    Prerequisites:
      1. gcloud CLI installed and authenticated (`gcloud auth login`)
      2. A Neon PostGIS database provisioned with schema & data loaded via:
           $env:DATABASE_URL="postgresql://..." ; .venv\Scripts\python.exe -m data_pipeline.etl_load
           $env:DATABASE_URL="postgresql://..." ; .venv\Scripts\python.exe -m ml.score_and_persist
      3. Set the parameters below before running.
#>

param(
    [Parameter(Mandatory = $true)][string]$ProjectId,
    [string]$Region = "asia-south1", # Mumbai region for low-latency India access
    [Parameter(Mandatory = $true)][string]$NeonDatabaseUrl,
    [Parameter(Mandatory = $true)][string]$NeonReadonlyUrl,
    [Parameter(Mandatory = $true)][string]$JwtSecretKey,
    [string]$GeminiApiKey = ""
)

$ErrorActionPreference = "Stop"
$RepoName = "fleetiq"

Write-Host "[1/6] Configuring gcloud project & enabling required APIs..." -ForegroundColor Cyan
gcloud config set project $ProjectId
gcloud services enable run.googleapis.com artifactregistry.googleapis.com cloudbuild.googleapis.com secretmanager.googleapis.com

Write-Host "[2/6] Ensuring Artifact Registry repository exists..." -ForegroundColor Cyan
gcloud artifacts repositories create $RepoName `
    --repository-format=docker `
    --location=$Region `
    --description="FleetIQ container images" 2>$null

$BackendImage = "$Region-docker.pkg.dev/$ProjectId/$RepoName/fleetiq-backend:latest"
$FrontendImage = "$Region-docker.pkg.dev/$ProjectId/$RepoName/fleetiq-frontend:latest"

Write-Host "[3/6] Building and pushing FastAPI Backend image via Cloud Build..." -ForegroundColor Cyan
gcloud builds submit --tag $BackendImage --file backend/Dockerfile .

Write-Host "[4/6] Deploying FastAPI Backend to Cloud Run (scale-to-zero)..." -ForegroundColor Cyan
$LlmProvider = if ($GeminiApiKey -ne "") { "gemini" } else { "mock" }
gcloud run deploy fleetiq-backend `
    --image $BackendImage `
    --region $Region `
    --platform managed `
    --allow-unauthenticated `
    --min-instances 0 `
    --max-instances 3 `
    --memory 1Gi `
    --set-env-vars "DATABASE_URL=$NeonDatabaseUrl,READONLY_DATABASE_URL=$NeonReadonlyUrl,JWT_SECRET_KEY=$JwtSecretKey,LLM_PROVIDER=$LlmProvider,LLM_MODEL=gemini-2.5-flash,GEMINI_API_KEY=$GeminiApiKey,CORS_ORIGINS=*"

$BackendUrl = (gcloud run services describe fleetiq-backend --region $Region --format "value(status.url)").Trim()
Write-Host "  Backend URL: $BackendUrl" -ForegroundColor Green

Write-Host "[5/6] Building Next.js Frontend image pointing to Backend URL..." -ForegroundColor Cyan
Push-Location frontend
gcloud builds submit `
    --config /dev/stdin `
    --substitutions "_IMAGE=$FrontendImage,_API_URL=$BackendUrl" . 2>$null
# Alternative portable build using local docker push:
docker build --build-arg NEXT_PUBLIC_API_BASE_URL=$BackendUrl -t $FrontendImage .
gcloud auth configure-docker "$Region-docker.pkg.dev" --quiet
docker push $FrontendImage
Pop-Location

Write-Host "[6/6] Deploying Next.js Frontend to Cloud Run (scale-to-zero)..." -ForegroundColor Cyan
gcloud run deploy fleetiq-frontend `
    --image $FrontendImage `
    --region $Region `
    --platform managed `
    --allow-unauthenticated `
    --min-instances 0 `
    --max-instances 2 `
    --memory 512Mi `
    --set-env-vars "NEXT_PUBLIC_API_BASE_URL=$BackendUrl"

$FrontendUrl = (gcloud run services describe fleetiq-frontend --region $Region --format "value(status.url)").Trim()

# Lock backend CORS strictly to deployed frontend origin
gcloud run services update fleetiq-backend `
    --region $Region `
    --update-env-vars "CORS_ORIGINS=$FrontendUrl"

Write-Host "`nFleetIQ deployed successfully!" -ForegroundColor Green
Write-Host "  Frontend: $FrontendUrl"
Write-Host "  Backend : $BackendUrl/docs"
