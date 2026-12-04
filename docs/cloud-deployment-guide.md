# Soundwave: zero-to-cloud continuous deployment (Windows / PowerShell)

This guide targets the supplied Soundwave snapshot `496154af8ea70c38189cfe4d867e88fed87369ad`. No Firebase project is required. The result is one publicly accessible HTTPS Cloud Run service serving the existing React frontend and Node HTTP API, using Cloud SQL PostgreSQL and a private Cloud Storage media bucket. GitHub Actions tests and deploys the exact production image for successful pushes to `main`. Local Vite, Docker Compose, JWT/Argon2id authentication and existing SQL repositories remain supported.

**Status:** implementation supplied for review; no live cloud resources were created or tested by the author. See `docs/deployment-validation.md` for local checks and limitations. This is a capstone/demo deployment, not a security-certified production platform. The guide assumes a new, dedicated Google Cloud project and a GitHub repository you administer. If the team already has a repository, use that repository, not a second public copy. Do not deploy previously stored credentials or production data from Interview Buddy.

## 1. Install tools and obtain access

Install PowerShell 7 (not Windows PowerShell 5.1), Git, GitHub CLI (`gh`), Google Cloud CLI (`gcloud`), and Node.js 22 (current patch). Docker Desktop is optional locally but useful for testing the production image. Installers: [PowerShell](https://learn.microsoft.com/powershell/scripting/install/installing-powershell-on-windows), [Git](https://git-scm.com/download/win), [GitHub CLI](https://cli.github.com/), [Google Cloud CLI](https://cloud.google.com/sdk/docs/install), [Node](https://nodejs.org/), [Docker Desktop](https://docs.docker.com/desktop/setup/install/windows-install/). Open a new PowerShell 7 terminal after installing.

```powershell
$PSVersionTable.PSVersion
$PSNativeCommandUseErrorActionPreference = $true
git --version
gh --version
gcloud --version
node --version
gh auth login
gcloud auth login
```

You need GitHub repository admin access (Actions, variables, secrets and environments) and sufficient Google Cloud permissions to create the project, link billing, enable APIs and create IAM, SQL, storage and Run resources. For a school-managed organization, obtain approval or have an authorized administrator perform those steps. Never add billing to a team project without authorization.

## 2. Integrate the code into your repository

Clone your team's repository (replace with your actual URL), and create a branch. If the repository does not exist, create a private repository on GitHub, import the original project files (including hidden `.github` files) into a `main` branch, then follow these steps.

```powershell
git clone https://github.com/CPSC-491-Soundwave/Soundwave-Live-Version.git
Set-Location Soundwave-Live-Version
git switch main
git pull --ff-only
git switch -c feature/cloud-continuous-deployment
```

Extract `Soundwave-deployment-changes.zip` to a separate folder; overlay its contents onto the repository root, including `.github`, `.gitignore` and `.dockerignore`. Example if both downloads are in your Downloads directory:

```powershell
$overlay = Join-Path $env:TEMP ('soundwave-overlay-' + [Guid]::NewGuid())
Expand-Archive -LiteralPath (Join-Path $HOME 'Downloads/Soundwave-deployment-changes.zip') -DestinationPath $overlay
Get-ChildItem -LiteralPath $overlay -Force | ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination (Get-Location).Path -Recurse -Force }
git status --short
git diff --stat
git diff -- .github/workflows/ci.yml server/src/app.js server/src/server.js database/migrate.js
```

Do not overwrite newer team work without reviewing the diff. The full archive is a snapshot, not a substitute for merging changes into current `main`. Review `docs/deployment-validation.md` and the two workflows. The CD workflow must be on the default branch to receive `workflow_run` events. Do not merge until the infrastructure and variables below are configured; an early merge can result in a failed deployment, but does not delete data.

## 3. Create a Google Cloud project and billing account

Visit https://console.cloud.google.com/. Create an account if necessary. In **Billing**, create/select a billing account and add a payment method (or approved credit). In **Manage resources** create a project, or run:

```powershell
$Project = 'soundwave-your-unique-project-id'  # CHANGE: globally unique, lowercase
$Region = 'us-west1'                          # CHANGE if needed; keep services in the same region
$Service = 'soundwave'
$SqlName = 'soundwave-db'
$Registry = 'soundwave-images'
$Bucket = "$Project-media"                  # must be globally unique
$Repo = (gh repo view --json nameWithOwner --jq .nameWithOwner).Trim()
$RepoId = (gh api "repos/$Repo" --jq .id).Trim()
$DemoUser = 'soundwave_smoke'                # reserved automation account; do not rename in the UI

gcloud projects create $Project --name='Soundwave'
gcloud config set project $Project
gcloud billing accounts list
```

If you created the project in the Console, skip `gcloud projects create`. Link the project to your billing account using the Console (Billing > My projects > Link billing account) or use:

```powershell
$BillingAccount = 'REPLACE-WITH-BILLING-ACCOUNT-ID'
gcloud billing projects link $Project --billing-account=$BillingAccount
gcloud billing projects describe $Project
gcloud services enable run.googleapis.com sqladmin.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com storage.googleapis.com iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com cloudresourcemanager.googleapis.com logging.googleapis.com --project=$Project
$ProjectNumber = (gcloud projects describe $Project --format='value(projectNumber)').Trim()
$SqlConnection = "${Project}:${Region}:${SqlName}"
```

Set a billing budget and alerts in **Billing > Budgets & alerts** before continuing. Cloud SQL is billed even when the website is idle; storage, artifact registry, network transfer and Cloud Run also incur charges. Budget alerts are not spending caps. Check the current [Google Cloud pricing calculator](https://cloud.google.com/products/calculator), [Cloud SQL pricing](https://cloud.google.com/sql/pricing) and [Cloud Run pricing](https://cloud.google.com/run/pricing). Use the smallest approved instance for a class demo; this guide chooses a shared-core, single-zone instance rather than a high-availability production database.

Keep these PowerShell variables in the same terminal. If you open a new one, re-enter them (no secret values need to be stored in a script).

## 4. Create PostgreSQL and the media bucket

```powershell
gcloud sql instances create $SqlName --project=$Project --region=$Region --database-version=POSTGRES_16 --edition=ENTERPRISE --tier=db-f1-micro --storage-size=10 --availability-type=ZONAL --backup-start-time=08:00 --deletion-protection
gcloud sql databases create soundwave_prod --instance=$SqlName --project=$Project
gcloud sql instances describe $SqlName --project=$Project --format='value(connectionName)'
```

If the selected region doesn't support the tier, use the Cloud SQL Console to select the smallest approved PostgreSQL Enterprise instance. Keep the same database/instance names or update the workflow. Do not add your IP or `0.0.0.0/0` to authorized networks: Cloud Run connects using Cloud SQL's authenticated Unix socket. The Cloud SQL instance must have a usable public IP for this setup (default); do not enable private-IP-only unless you also configure networking. Enable automated backups; choose retention and point-in-time recovery according to budget and policy.

In the Cloud Console, open **SQL > soundwave-db > Users > Add user account**. Select built-in authentication, username `soundwave_app`, and a strong unique generated password from your password manager. Save that password securely: you will enter it in Secret Manager in step 6. This dedicated database account owns/creates Soundwave's objects in the new database, including `pg_trgm`; it is not the default `postgres` user. The same SQL role is used by the runtime and migration job in this demo design. For a real production system use separate migration-owner and runtime DML roles and grant only necessary privileges.

Create a private bucket with uniform bucket-level access and public access prevention:

```powershell
gcloud storage buckets create "gs://$Bucket" --project=$Project --location=$Region --uniform-bucket-level-access --public-access-prevention
gcloud artifacts repositories create $Registry --project=$Project --location=$Region --repository-format=docker
```

Confirm you have permission to distribute the audio publicly via the app (only authorized users should stream it). The supplied `mediaFiles/license.txt` is an attribution note; confirm the actual file and license scope before uploading. Use approved audio or replace the fixture with approved audio at the same path and update catalog metadata if necessary. The seed associates track 3005 with `mediaFiles/test.mp3`; this exact object path is required by the smoke tests. If using the existing approved fixture:

```powershell
gcloud storage cp .\mediaFiles\test.mp3 "gs://$Bucket/mediaFiles/test.mp3" --project=$Project
gcloud storage ls "gs://$Bucket/mediaFiles/" --project=$Project
```

The application mounts the private bucket at `/mnt/music` read-only. Existing database paths such as `mediaFiles/test.mp3` resolve to `/mnt/music/mediaFiles/test.mp3`. No public object URLs are used. The existing `realpath`, file stat and range streaming behavior must pass the live smoke test. Read-only is deliberate: the current repository has a CLI importer, not a deployed admin upload system. If the team adds uploads, implement a controlled Cloud Storage write path and transactional metadata handling rather than silently changing this mount to writable.

## 5. Create separate service identities and permissions

```powershell
gcloud iam service-accounts create soundwave-deploy --project=$Project --display-name='GitHub release deployer'
gcloud iam service-accounts create soundwave-runtime --project=$Project --display-name='Soundwave web runtime'
gcloud iam service-accounts create soundwave-job --project=$Project --display-name='Soundwave database jobs'
$DeploySA = "soundwave-deploy@$Project.iam.gserviceaccount.com"
$RuntimeSA = "soundwave-runtime@$Project.iam.gserviceaccount.com"
$JobSA = "soundwave-job@$Project.iam.gserviceaccount.com"

foreach ($role in @('roles/run.developer','roles/run.invoker')) {
    gcloud projects add-iam-policy-binding $Project --member="serviceAccount:$DeploySA" --role=$role --condition=None
}
gcloud artifacts repositories add-iam-policy-binding $Registry --project=$Project --location=$Region --member="serviceAccount:$DeploySA" --role=roles/artifactregistry.writer
foreach ($sa in @($RuntimeSA,$JobSA)) {
    gcloud iam service-accounts add-iam-policy-binding $sa --project=$Project --member="serviceAccount:$DeploySA" --role=roles/iam.serviceAccountUser
    gcloud projects add-iam-policy-binding $Project --member="serviceAccount:$sa" --role=roles/cloudsql.client --condition=None
}
gcloud storage buckets add-iam-policy-binding "gs://$Bucket" --member="serviceAccount:$RuntimeSA" --role=roles/storage.objectViewer
```

This project-scoped deployer can manage Cloud Run services/jobs in this dedicated project; restrict permissions further if sharing the project. It cannot directly read secret values. It can deploy workloads as the runtime/job identities, which is privileged: protect `main` and workflow changes. The runtime needs only bucket read access and its own secrets. The database job identity does not need bucket access. Artifact Registry and Cloud Run are in the same project; Cloud Run's managed service agent handles image pulls. Do not grant Owner/Editor to the GitHub deployer or download a service-account key.

## 6. Store production secrets

In Google Cloud Console open **Security > Secret Manager > Create secret**. Create exactly these four secrets, with the first version for each:

| Secret name | Secret value |
|---|---|
| `soundwave-db-password` | Exact password used for `soundwave_app` in step 4 |
| `soundwave-jwt` | Independent random signing secret, 48 random bytes or more (hex is fine) |
| `soundwave-media-ticket` | Different independent random signing secret, 48 random bytes or more |
| `soundwave-demo-password` | Strong password for the dedicated automation account, at least 16 characters |

To generate random signing values without putting them into shell history or displaying them, use PowerShell 7 and paste each value from the clipboard into the Console secret value field, save, then clear clipboard. Avoid clipboard syncing on shared machines.

```powershell
[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(48)) | Set-Clipboard
# Paste into soundwave-jwt, save, then clear clipboard:
Set-Clipboard -Value ''
[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(48)) | Set-Clipboard
# Paste into soundwave-media-ticket, save, then clear clipboard:
Set-Clipboard -Value ''
```

Use a password manager for the demo password because the identical value is also needed in GitHub. Never share the reserved automation account or change its username/password in the application. Use a separate account for interactive demonstrations if possible (see step 12). Grant only the identities that need each secret:

```powershell
foreach ($name in @('soundwave-db-password','soundwave-jwt','soundwave-media-ticket')) {
    gcloud secrets add-iam-policy-binding $name --project=$Project --member="serviceAccount:$RuntimeSA" --role=roles/secretmanager.secretAccessor
}
foreach ($name in @('soundwave-db-password','soundwave-demo-password')) {
    gcloud secrets add-iam-policy-binding $name --project=$Project --member="serviceAccount:$JobSA" --role=roles/secretmanager.secretAccessor
}
```

The CD workflow pins secret versions to `:1` to keep them stable. Do not recreate or rotate secrets on every deployment. For rotation create a new version, update the workflow reference, coordinate database password changes and verify the rollout. Signing-key rotations invalidate existing tokens/tickets.

## 7. Set up GitHub-to-Google Cloud authentication (OIDC)

The following creates a Workload Identity Federation provider bound to the numeric repository ID, default branch, and the exact CD workflow. No permanent Google key is required. Use the actual canonical repo name from `gh repo view`. Do not use the Interview Buddy provider.

```powershell
$Pool = 'github'
$Provider = 'soundwave-cd'
gcloud iam workload-identity-pools create $Pool --project=$Project --location=global --display-name='Soundwave GitHub Actions'
$PoolResource = (gcloud iam workload-identity-pools describe $Pool --project=$Project --location=global --format='value(name)').Trim()
$Condition = "assertion.repository_id == '$RepoId' && assertion.ref == 'refs/heads/main' && assertion.event_name == 'workflow_run' && assertion.workflow_ref == '$Repo/.github/workflows/cd.yml@refs/heads/main'"
$Mapping = 'google.subject=assertion.sub,attribute.repository_id=assertion.repository_id,attribute.ref=assertion.ref,attribute.event_name=assertion.event_name,attribute.workflow_ref=assertion.workflow_ref'
gcloud iam workload-identity-pools providers create-oidc $Provider --project=$Project --location=global --workload-identity-pool=$Pool --display-name='Soundwave CD main only' --issuer-uri='https://token.actions.githubusercontent.com' --attribute-mapping=$Mapping --attribute-condition=$Condition
gcloud iam service-accounts add-iam-policy-binding $DeploySA --project=$Project --role=roles/iam.workloadIdentityUser --member="principalSet://iam.googleapis.com/$PoolResource/attribute.repository_id/$RepoId"
$WifProvider = "$PoolResource/providers/$Provider"
$WifProvider
```

IAM changes may take several minutes to propagate. The workflow uses GitHub's `id-token: write` permission and `google-github-actions/auth`. If the claim condition rejects authentication, inspect the non-secret workflow metadata and actual default branch/repository spelling; do not broaden the policy to all GitHub repositories. See [official authentication action](https://github.com/google-github-actions/auth#workload-identity-federation-through-a-service-account).

## 8. Provision an initial Cloud Run service

Create a small placeholder service once, so the first real release can be tested on a tagged candidate URL without changing the production URL's traffic. The placeholder exposes no application data. The administrator grants public Cloud Run access just once; Soundwave's application authentication still protects private APIs and streams.

```powershell
gcloud run deploy $Service --project=$Project --region=$Region --image=us-docker.pkg.dev/cloudrun/container/hello --service-account=$RuntimeSA --allow-unauthenticated --port=8080 --min-instances=0 --max-instances=2 --quiet
$PublicUrl = (gcloud run services describe $Service --project=$Project --region=$Region --format='value(status.url)').Trim()
$PublicUrl
```

Open the URL; expect the Google hello page until the first release. If an organization policy prevents granting `allUsers` access, ask the administrator about approved public service configuration (such as disabling the Invoker IAM check when allowed); do not disable organization security policies yourself. If the website must remain private, this particular public-HTTPS smoke approach must be adapted.

## 9. Configure GitHub Actions variables and secret

On GitHub go to **Settings > Environments > New environment**, create `production`. Restrict deployment branches to `main` if the repository plan supports it. Optional required reviewer creates a human approval gate (not fully automatic); leave it off if you want automatic CD after CI. Enable Actions under **Settings > Actions > General**, and permit the actions used in these workflows. Protect `main` with reviewed PRs and required CI checks (including `Production Release Image` after its first successful execution). Protect `.github/workflows` via CODEOWNERS or required reviews if available.

Use repository variables, not plaintext secrets in YAML. From the repository root with the previous PowerShell variables:

```powershell
$Vars = [ordered]@{
    GCP_PROJECT_ID = $Project
    GCP_REGION = $Region
    GCP_WIF_PROVIDER = $WifProvider
    GCP_DEPLOY_SERVICE_ACCOUNT = $DeploySA
    CLOUD_RUN_RUNTIME_SERVICE_ACCOUNT = $RuntimeSA
    CLOUD_RUN_JOB_SERVICE_ACCOUNT = $JobSA
    CLOUD_RUN_SERVICE = $Service
    CLOUD_SQL_INSTANCE = $SqlConnection
    ARTIFACT_REGISTRY_REPOSITORY = $Registry
    MEDIA_BUCKET = $Bucket
    DEMO_USERNAME = $DemoUser
    BOOTSTRAP_DEMO = 'true'
}
foreach ($item in $Vars.GetEnumerator()) {
    gh variable set $item.Key --repo $Repo --body ([string]$item.Value)
}
gh variable list --repo $Repo
gh secret set DEMO_PASSWORD --repo $Repo --env production
```

The last command prompts for the exact password stored in `soundwave-demo-password`. Alternatively add the secret in **Settings > Environments > production > Environment secrets**. No DB password or JWT secrets need to be copied into GitHub; only the dedicated smoke-test user's password is there.

`BOOTSTRAP_DEMO=true` authorizes the initial catalog and smoke-account creation. The bootstrap job seeds only if all three catalog tables are empty, never overwrites existing passwords or data, and rejects a conflicting existing account. Turn it off immediately after first success.

## 10. Merge and deploy

Before pushing the branch, run the dependency-free test, inspect the changes and optionally execute the existing project tests as documented in the original README (requires local PostgreSQL for DB tests).

```powershell
node --test server/test/production-frontend.test.js
npm --prefix server ci
npm --prefix server test
npm --prefix client ci
npm --prefix client run test:run
npm --prefix client run lint
npm --prefix client run build
git status --short
git add .github/workflows/ci.yml .github/workflows/cd.yml .gitignore .dockerignore Dockerfile.production database/migrate.js server/src/app.js server/src/server.js server/src/static/frontend.js server/test/production-frontend.test.js server/scripts/bootstrap-demo.mjs scripts/smoke-test-deployed.mjs docs/cloud-deployment-guide.md docs/deployment-validation.md README.md
git diff --cached --stat
git commit -m 'Add verified Cloud Run continuous deployment for Soundwave'
git push -u origin feature/cloud-continuous-deployment
gh pr create --base main --title 'Add automated Cloud Run deployment' --body 'Retain PostgreSQL and JWT auth; publish tested production image, migrate schema, validate candidate media playback, then promote verified release.'
```

Review the PR and let all tests pass; merge using the team's peer-review policy. In GitHub **Actions**, inspect `Soundwave CI` for the push to main (not the PR run) and then `Soundwave CD`. The first deployment should:

1. Build and test the exact combined production container using disposable PostgreSQL and media fixture; upload its image artifact for the main commit.
2. Download that artifact in CD, verify its revision label, and push it to Artifact Registry; use its digest, not a mutable tag, for deployment.
3. Apply pending migrations in a Cloud Run Job. The migration advisory lock prevents concurrent runners from racing. No ordinary deployment seeds the database.
4. Execute the explicit bootstrap job if `BOOTSTRAP_DEMO=true`.
5. Deploy a tagged candidate revision with zero production traffic; use private Cloud Storage mount and secrets from Secret Manager.
6. Test the candidate HTTPS URL: real production HTML/JS, release SHA, database-backed search, login, private routes, media cookie, range bytes, invalid range and revocation.
7. Recheck that the commit is still the main tip, promote the candidate, and check the public URL. Attempt to restore previous traffic on failed public checks. Remove the candidate tag.

After the first successful CD run:

```powershell
gh variable set BOOTSTRAP_DEMO --repo $Repo --body false
gcloud run jobs delete soundwave-bootstrap --project=$Project --region=$Region --quiet
gcloud run services describe $Service --project=$Project --region=$Region --format='value(status.url)'
```

Delete the bootstrap job only after success, not while CD is running. Future commits migrate only; they do not reseed or reset the demo account. Do not leave bootstrap enabled as a normal deployment habit.

## 11. Verify the website and continuous deployment

```powershell
$PublicUrl = (gcloud run services describe $Service --project=$Project --region=$Region --format='value(status.url)').Trim()
Invoke-RestMethod "$PublicUrl/health"
Invoke-RestMethod "$PublicUrl/release.json"
Invoke-RestMethod "$PublicUrl/api/search?q=Kontekst&type=all"
Start-Process $PublicUrl
gh run list --repo $Repo --workflow cd.yml --limit 5
```

Expected `/health`: `{"status":"ok"}`. `/release.json` reports the 40-character deployed commit SHA, which must match the successful main CI run. In a browser, authenticate using an authorized test account, search for the approved track 3005, play it, pause, seek, navigate to Library, and confirm playback continues. Check the browser Network tab for a 206 stream response and Secure/HttpOnly `sw_media` cookie (never capture its value). Refresh a routed page to verify the SPA fallback. Existing app behavior does not persist login across refresh; this deployment does not change that.

For proof of continuous deployment, make a harmless reviewed change (e.g. documentation), merge it, and compare `/release.json` before and after. Verify catalog data and a previously saved Favorite remain intact. Do not force a breaking migration to test failure. Record the CI run link, CD run link, before/after SHA, live smoke-test summary and screenshot with secrets redacted. To prove CI gating, a deliberately failing test on a PR should block merging; do not intentionally merge failing code into main.

## 12. Add demo accounts and tracks after setup

The app has no public registration or completed admin upload. Keep the automation account reserved; anyone who renames it will break future deployment smoke tests. To create a separate standard account, use the bootstrap script in a separate one-time Cloud Run job with its own password secret and username. It creates the user without modifying any existing catalog if non-empty. In Secret Manager create `soundwave-presenter-password` (version 1) with a strong unique password and grant it to the job service account. Then:

```powershell
gcloud secrets add-iam-policy-binding soundwave-presenter-password --project=$Project --member="serviceAccount:$JobSA" --role=roles/secretmanager.secretAccessor
$Image = (gcloud run revisions describe (gcloud run services describe $Service --project=$Project --region=$Region --format='value(status.latestReadyRevisionName)') --project=$Project --region=$Region --format='value(spec.containers[0].image)').Trim()
$DbEnv = "PGHOST=/cloudsql/$SqlConnection,PGPORT=5432,PGUSER=soundwave_app,PGDATABASE=soundwave_prod,DEMO_USERNAME=presenter"
gcloud run jobs deploy soundwave-presenter --project=$Project --region=$Region --image=$Image --service-account=$JobSA --set-cloudsql-instances=$SqlConnection --set-env-vars=$DbEnv '--set-secrets=PGPASSWORD=soundwave-db-password:1,DEMO_PASSWORD=soundwave-presenter-password:1' --command=node --args=server/scripts/bootstrap-demo.mjs --tasks=1 --max-retries=0 --task-timeout=600s --quiet
gcloud run jobs execute soundwave-presenter --project=$Project --region=$Region --wait
gcloud run jobs delete soundwave-presenter --project=$Project --region=$Region --quiet
```

Use this only on a known good release; if a failed candidate is the latest ready revision, instead use the digest listed in the last successful CD job summary. The password is never printed by the script. For additional media, upload only licensed files to the bucket and insert matching catalog metadata using the existing importer in a separately configured trusted environment or a future admin ingestion job. Uploading an object alone does not add it to PostgreSQL. The migration job does not import media. Keep `mediaFiles/test.mp3` and track 3005 available for smoke tests.

## 13. Common problems

| Symptom | What to check |
|---|---|
| CI fails before CD | Read failing CI job; existing required tests are still enforced. Fix first, don't bypass checks. |
| CD never runs | Workflow must be on default branch; upstream workflow exact name `Soundwave CI`; only successful main push events deploy. Inspect Actions settings. |
| Stale CI run rejected | A newer main commit exists; only the newest successful commit may deploy. Re-run latest main CI if needed. |
| Download artifact missing | Main push `Production Release Image` job must publish artifact with matching run ID, attempt and SHA. For a rerun of failed jobs only, rerun **all jobs** to regenerate the artifact for the new attempt. |
| OIDC permission denied | Check provider path, numeric repository ID, main branch, workflow path/ref, condition and IAM propagation. |
| Cloud SQL connection fails | Verify connection name, Cloud SQL Client roles, service/job attachment, public IP connector availability, database and password. |
| Migration fails on `pg_trgm` | Check Cloud SQL PostgreSQL extension permissions and database ownership. Do not skip the search migration. |
| Candidate can't start | Inspect Cloud Run revision logs for secret access, startup, socket or FUSE mount errors. Confirm `PORT=8080` and gen2. |
| Media ticket issued but range 404 | Check exact object name, DB `media_path`, mount permissions, media root and existing path resolution. |
| Stream 401 | Verify cookie Secure/path, distinct stable signing secrets, correct user token and HTTPS origin. |
| Smoke login fails | GitHub environment password must equal the Secret Manager demo password; reserved username unchanged; initial bootstrap succeeded. |
| Candidate passes but public fails | Workflow attempts traffic rollback. Confirm traffic and logs manually; rollback does not undo SQL changes. |
| Duplicate volume error | Inspect current service volume config; use Cloud Run Console to verify the named `music` mount, then rerun the full release. |

Useful diagnostics:

```powershell
gcloud run services describe $Service --project=$Project --region=$Region
gcloud run services logs read $Service --project=$Project --region=$Region --limit=50
gcloud run jobs executions list --job=soundwave-migrate --project=$Project --region=$Region
gcloud sql instances describe $SqlName --project=$Project
gh run list --repo $Repo --limit 10
```

Do not paste raw passwords, JWTs, media cookies, or full service configuration containing credentials into Jira/screenshots. If a CD rerun is needed, rerun all jobs of the latest main CI run, or merge a reviewed fix. The workflow has no direct manual deploy bypass.

## 14. Rollback and costs after the final demonstration

Cloud Run revision rollback is a traffic operation, not a database rollback. Migrations must be additive/backward-compatible (expand then contract later) because the previous revision may still serve users when migrations run. Review backups before destructive changes. In emergencies, after stopping ongoing releases, select the previous verified revision:

```powershell
gcloud run revisions list --service=$Service --project=$Project --region=$Region
$PreviousRevision = 'REPLACE-WITH-PREVIOUS-VERIFIED-REVISION'
gcloud run services update-traffic $Service --project=$Project --region=$Region "--to-revisions=$PreviousRevision=100"
```

Cloud SQL is the main fixed-cost resource. After grading, archive approved data and evidence before deleting resources. Disable CD in GitHub Actions or remove its access first. Stop or delete the Cloud SQL instance according to the team's retention policy; stopping may still incur storage/backup costs. Remove the Cloud Run service/jobs, unused images and bucket only after confirming no data is needed. Deleting the dedicated Google Cloud project is destructive and should be done only with team approval. Set artifact retention/cleanup policy for old images while preserving rollback images. Monitor billing and usage regularly.

## 15. Official references

- Cloud Run deploy flags: https://cloud.google.com/sdk/gcloud/reference/run/deploy
- Cloud Run Jobs: https://cloud.google.com/run/docs/create-jobs
- Cloud Run Cloud Storage mount: https://cloud.google.com/run/docs/configuring/services/cloud-storage-volume-mounts
- Cloud SQL connection: https://cloud.google.com/sql/docs/postgres/connect-run
- Cloud SQL instance creation: https://cloud.google.com/sql/docs/postgres/create-instance
- Secrets: https://cloud.google.com/run/docs/configuring/services/secrets
- Traffic management: https://cloud.google.com/run/docs/rollouts-rollbacks-traffic-migration
- GitHub OIDC: https://github.com/google-github-actions/auth
- GitHub workflow_run: https://docs.github.com/actions/using-workflows/events-that-trigger-workflows#workflow_run
