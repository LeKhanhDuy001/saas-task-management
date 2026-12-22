# Private S3 attachment storage

TaskFlow uses the S3 adapter in production and preserves the local adapter for development/test. Browser uploads and downloads go through the backend on the same origin (not directly to S3). They use five-minute signed tickets, verified membership, MIME/size checks, and quota enforcement. All backend replicas must share the same independent `TASK_FILE_TICKET_SECRET`. S3 credentials are never sent to the browser. No S3 CORS configuration is needed for this flow.

## Configure in AWS Console

1. Create a **dedicated general-purpose private bucket** in the backend region. Block all public access, use Bucket owner enforced, and enable default SSE-S3 encryption.
2. Attach an EC2 instance role with the permissions in `backend-iam-policy.example.json`, replacing the bucket placeholder. Do not create long-lived access keys. The role also needs the separately scoped SES and ECR permissions required by those services.
3. Apply the example HTTPS-only bucket policy after replacing the placeholder. Apply the lifecycle configuration **only to this dedicated bucket**, preserving any necessary existing lifecycle rules. Do not set expiration on the permanent `workspaces/` prefix.
4. Set `TASK_FILE_STORAGE=s3`, `TASK_S3_BUCKET` and `AWS_REGION` in the backend Compose environment. Keep the private network's S3 connectivity available via a gateway endpoint or outbound routing.

## Integrity and retention

- The backend creates an immutable staging object under `staging/workspaces/<workspaceId>/cards/<cardId>/<uuid>`.
- On confirmation, the backend checks the expected size and quota, creates the permanent object under `workspaces/<workspaceId>/cards/<cardId>/<uuid>` and records its metadata in PostgreSQL. Retry never overwrites confirmed content.
- Staging objects expire after two days through the lifecycle rule. Failed confirmations may leave unreferenced permanent objects; optional `TASK_S3_ORPHAN_CLEANUP_ENABLED=true` on a designated backend checks older objects against the authoritative database and uses transaction locks before removal. Keep disabled until integration tests and backup/restore policy are approved.
- S3 and PostgreSQL are not a single atomic transaction. If object deletion fails after DB deletion, the orphan cleanup can remove the object later. Do not enable cleanup while doing database restoration or migrating existing data.
- Versioning can help recover deleted files, but adds storage cost; choose a separate retention policy for noncurrent permanent versions to match your backup policy. Keep the active files.
- Use a new database for an empty cloud deployment. To carry over local data, you must also export local attachments into the matching permanent keys before enabling cloud traffic. A database snapshot alone cannot restore files.
- Signed URLs are bearer tickets. Avoid recording request paths in application/proxy logs; restrict access to ALB and error logs, which may still contain request paths. Do not publish these logs or URLs.

Verify with real AWS after the resources exist: upload, confirm, download and delete a small file, deny cross-workspace access, test across two replicas, check private-bucket access, and verify staging lifecycle configuration. The local unit tests mock S3 and cannot substitute for this integration test.
