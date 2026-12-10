
# SCRUM-225: Admin Upload Abuse-Case Test Matrix

## Overview

- Author: Daniel Price
- Sprint: 6
- Jira: SCRUM-225

## Objective

Expand regression coverage for Soundwave's media
upload and import pipeline by testing invalid,
malformed, oversized, and unauthorized cloud
upload scenarios.

The objective is to verify that existing validation
and error-handling controls behave as expected
without requiring production credentials or
modifying production data.

## Implementation Scope

The current application supports reviewed media
uploads through the Soundwave Media Import
GitHub Actions workflow.

The inspected implementation does not expose
an application-level administrator music upload
endpoint.

This assessment therefore targets the existing
manifest validation, file verification, cloud
upload helper, and database import boundaries.

## Abuse-Case Test Matrix

| ID | Scenario | Expected Result | Coverage |
|---|---|---|---|
| AU-01 | Path traversal | Invalid path rejected | Existing |
| AU-02 | Unsupported file extension | Manifest rejected | Existing |
| AU-03 | Invalid SHA-256 hash | Manifest rejected | Existing |
| AU-04 | Duplicate media path | Manifest rejected | Existing |
| AU-05 | Empty manifest | Manifest rejected | Existing |
| AU-06 | Missing media file | Preflight rejected | Existing |
| AU-07 | Modified media contents | Hash mismatch rejected | Existing |
| AU-08 | Cloud HTTP 401 or 403 | Upload fails safely | Existing, mocked |
| AU-09 | Existing cloud object | No overwrite | Existing, mocked |
| AU-10 | More than 20 tracks | Manifest rejected | New |
| AU-11 | Empty MP3 file | Preflight rejected | New |
| AU-12 | File larger than 64 MiB | Preflight rejected | New |
| AU-13 | Directory named as MP3 | Preflight rejected | New |
| AU-14 | Symlink outside media root | Preflight rejected | New |
| AU-15 | Corrupt second track | Entire preflight batch rejected | New |
| AU-16 | Cloud HTTP 400 or 413 | Failure without retry or sensitive error disclosure | New, mocked |
| AU-17 | Invalid audio metadata | Import rejected | Existing |
| AU-18 | Database insertion failure | Failed transaction rolled back | Existing, fake DB |
| AU-19 | Valid reviewed manifest | Validation succeeds | Existing |
| AU-20 | Unauthenticated application upload | Application denies upload | Blocked: endpoint absent |
| AU-21 | Standard-user application upload | Application denies upload | Blocked: endpoint absent |
| AU-22 | Administrator application upload | Authorized upload succeeds | Blocked: endpoint absent |

## Files Modified

- scripts/media-import.test.mjs
- docs/scrum225-upload-abuse-case-matrix.md

No production application code, database schema,
or dependencies were modified.

## Verification Commands

Run from the repository root:

```bash
node --test scripts/media-import.test.mjs database/test/media-importer.test.js
node scripts/upload-media.mjs --check
```


## Local Verification Results

Environment: Windows, PowerShell

### Media Upload Tests

- Total: 11
- Passed: 10
- Failed: 0
- Skipped: 1

### Combined Media Upload and Importer Tests

- Total: 18
- Passed: 16
- Failed: 1
- Skipped: 1

Both non-passing tests are related to Windows
symbolic-link creation permissions (EPERM).

No Windows security settings were modified.

Final symbolic-link verification is deferred
to the Linux GitHub Actions CI environment.

### CI/CD Verification

Done


## CI Integration

The existing CI workflow already executes
scripts/media-import.test.mjs alongside the database
media importer tests.

The new cases therefore require no changes to
the CI workflow.

## Security and Test Isolation

- Temporary filesystem fixtures are cleaned up.
- Cloud HTTP requests are mocked.
- No real authentication tokens are required.
- No production database is accessed.
- No production cloud objects are created or modified.
- Cloud authentication and application-role
  authorization are not treated as equivalent.

## Known Limitations

Live cloud IAM permissions have not been verified
by these automated tests.

Application-level administrator and standard-user
upload authorization tests remain blocked until
a dedicated application endpoint exists.

MP3 extension and hash validation alone do not
prove that a file contains valid audio.

Database rollback coverage uses a fake database,
not a live PostgreSQL transaction.

The tests verify the existing scoped safeguards
and do not establish complete upload security.

## Conclusion

SCRUM-225 adds five automated regression tests
covering seven additional abuse scenarios in the
existing media upload pipeline.

The test matrix distinguishes newly authored
coverage, existing coverage, and blocked scenarios.

Final Jira closure depends on the agreed ticket
scope, local verification, and reviewed CI results.
