# Add songs through GitHub Actions

Soundwave Media Import is a separate, manual production operation. Normal CI/CD
continues to deploy application code and migrations; it does not import audio.
The initial reviewed batch is the two Interview Buddy MP3s in
`database/media-import.json`. Only upload audio approved for use in the app.

## One-time setup by the Google Cloud owner

The workflow reuses the existing GitHub OIDC identity, Cloud SQL connection,
`soundwave-db-password:1` secret, production verification account, and immutable
production image. No cloud credentials or database passwords are added to GitHub.

For the deployment shown in the repository configuration, the cloud owner runs:

```powershell
gcloud storage buckets add-iam-policy-binding gs://soundwave-516704-media --member=serviceAccount:soundwave-deploy@soundwave-516704.iam.gserviceaccount.com --role=roles/storage.objectCreator
gcloud storage buckets add-iam-policy-binding gs://soundwave-516704-media --member=serviceAccount:soundwave-job@soundwave-516704.iam.gserviceaccount.com --role=roles/storage.objectViewer
```

These grants are scoped to the media bucket. Object Creator permits creating
objects without granting overwrite or delete access. The import job reads the
private bucket through a read-only mount. The runtime's existing access stays
unchanged. Existing Cloud Run job management, service-account impersonation,
Cloud SQL and secret access must already work for the deployment workflow.

If the live OIDC policy restricts specific workflow files, the owner must also
allow `.github/workflows/import-media.yml` from this repository's `main` branch.
Keep the existing repository/branch restrictions. Configure GitHub's `production`
environment to allow only main and require team review where available.

The workflow uses existing repository variables: `GCP_PROJECT_ID`, `GCP_REGION`,
`GCP_WIF_PROVIDER`, `GCP_DEPLOY_SERVICE_ACCOUNT`,
`CLOUD_RUN_JOB_SERVICE_ACCOUNT`, `CLOUD_RUN_SERVICE`, `CLOUD_SQL_INSTANCE`,
`MEDIA_BUCKET`, and `DEMO_USERNAME`. It also needs the existing production
environment secret `DEMO_PASSWORD` to verify playback. This must be the deployed
verification account's password, not a local development login.

## First import

1. Review and push this change on the team's development branch, including both
   MP3s and their manifest. Merge through the team's normal reviewed PR process.
2. Wait for Soundwave CI and Soundwave CD for the latest main commit to succeed.
3. In GitHub Actions, select **Soundwave Media Import**, choose **Run workflow**,
   select **main**, enter `IMPORT`, and run it. Complete any configured production
   environment approval.
4. Require all steps to pass. The last verification logs a PASS for each song's
   production search, authenticated stream, seek range and full-file SHA-256.
5. In the deployed website, log in, search `Interview Buddy`, select each song,
   and press Play in the bottom player to check browser playback.

The workflow refuses to run from another branch, shares the CD concurrency lock,
and checks `/release.json` against its commit before uploading. It takes the
immutable image digest from the revision receiving 100% of production traffic.
The packaged manifest and importer therefore come from the deployed release.
The image contains no audio files.

Uploads use the Cloud Storage JSON API with `ifGenerationMatch=0`: existing
objects are never overwritten. The import job checks every cloud file against
the manifest's SHA-256 before database writes, stages only those files, validates
their audio metadata, and uses the existing transactional importer. A session
advisory lock serializes this job's imports. Do not run other local/legacy
importers against production concurrently; they do not acquire that lock.

## Failures and reruns

- **403 upload:** owner checks the upload identity's bucket Object Creator grant.
- **Job cannot read the mount:** owner checks the job identity's Object Viewer
  grant and configured bucket.
- **Commit mismatch:** wait for successful CD of latest main, then rerun.
- **Existing object:** upload leaves it untouched; the job must still verify its
  hash. A hash mismatch stops before this job writes catalog data. Investigate
  the conflict; use a new filename for a deliberate replacement.
- **Database/import failure:** each song is a separate transaction. Earlier
  successful songs may remain imported. Reruns skip existing media paths, so fix
  the cause and rerun. Do not reseed, reset production, or delete songs to retry.
- **Playback verification failure:** uploaded objects and imported rows remain;
  inspect the job/logs and site before rerunning. Verification retries briefly
  to allow the service's bucket filesystem cache to see new objects.

A successful workflow removes its one-time Cloud Run job. Failed runs retain
`soundwave-media-<run-id>-<attempt>` for inspection; the cloud owner can delete
that specific job after resolving the failure. Removing the job does not remove
audio or catalog data. Workflow logs never print authentication tokens/passwords.

## Future batches

Add MP3s directly under `mediaFiles/`. Edit `database/media-import.json` to list
only the intended batch (maximum 20 files, 64 MiB per file), using repository-
relative paths and SHA-256 hashes. Names support letters, numbers, spaces,
underscores, parentheses, periods and hyphens. Use new filenames for new content.

Get each hash in PowerShell:

```powershell
(Get-FileHash -Algorithm SHA256 -LiteralPath '.\mediaFiles\Your Song.mp3').Hash.ToLowerInvariant()
```

Check before pushing:

```powershell
node --test scripts/media-import.test.mjs
node scripts/upload-media.mjs --check
```

Commit the manifest and its listed MP3s together; use reviewed PRs, wait for CD,
then run the manual workflow again. Existing songs outside the batch are kept.
The manifest is included in the release image so any manifest change requires
the normal deployment first.

## Validation status

Before pushing this change, the following passed locally:

- Production Docker image build, including the packaged import entry point.
- All 13 focused manifest/upload/importer tests under Linux.
- GitHub workflow syntax checks and embedded shell lint for the new workflow.
- Fresh PostgreSQL import using the production image: exactly two tracks,
  unrelated `test.mp3` excluded; rerun added zero tracks and retained two.
- Authenticated search, media cookie, range requests, and full-file SHA-256
  verification against the running local website for both tracks.
- Both production frontend regression tests and `git diff --check`.

Live GitHub/GCP execution and the actual IAM grants must be verified after
merge. Local checks cannot prove cloud access or that the production secret
matches the verification account.

References: [Cloud Storage roles](https://docs.cloud.google.com/storage/docs/access-control/iam-roles),
[object upload preconditions](https://docs.cloud.google.com/storage/docs/json_api/v1/objects/insert),
[Cloud Run job mounts](https://docs.cloud.google.com/run/docs/configuring/jobs/cloud-storage-volume-mounts).
