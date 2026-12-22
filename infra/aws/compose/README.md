# TaskFlow production deployment (manual AWS Console)

This repository is prepared for separate frontend/backend EC2 instances behind public/internal ALBs, an RDS PostgreSQL database and a private S3 bucket. The files here are application configuration, not infrastructure creation. No AWS resource is created by committing them.

## Build and publish images to ECR

Run the following from the repository root, first testing locally. Build with the platform used by your EC2 instances. Use the same verified Git commit for all three images and immutable image tags (or digests) in production.

```bash
docker build --target runtime -t taskflow-backend:prod-check src/backend
docker build --target migration -t taskflow-migration:local src/backend
docker build --build-arg VITE_AUTH_API_MODE=api --build-arg VITE_API_BASE_URL=/api/v1 -t taskflow-frontend:prod-check src/frontend
bash scripts/cloud-production-smoke.sh
```

Create three ECR repositories in the Console and follow their push instructions. Use ECR authorization on each deployment host via its instance IAM role, not credentials in source files. ECS/Terraform/CI are not required for the manual EC2 approach.

## Prepare runtime configuration

Copy each role's `.env.example` to `.env` on its deployment host (not Git), set permissions to 600, and replace all placeholders, including secret values. Use a secret manager or protected configuration distribution process. Generate three distinct stable random secrets (e.g. three separate `openssl rand -hex 32` calls): access JWT, refresh JWT, and file ticket. All replicas must use the same values; changing them invalidates existing tokens.

- Backend: set `APP_WEB_URL` to the exact public HTTPS origin (no path or trailing slash). Use RDS **runtime** credentials in `DATABASE_URL`; configure the S3 bucket and SES sender. Activate the Stripe worker only after keys/webhooks are ready and worker behavior has been validated.
- Migration: use a separate schema-owner connection in `DIRECT_URL`. Run once before rolling out the backend; never reset a database. The migration image also inserts the three workspace roles and missing Free/Pro plan definitions without overwriting existing rows. Newly inserted Pro is inactive until you configure the actual Stripe price. After creating the matching Stripe test Product/Price, use the explicit configuration command below; it verifies the price and refuses to replace an already configured different Stripe price. Grant the application role only the schema usage, table CRUD, sequence rights, and default privileges necessary for current and future migrations.
- Frontend: set `API_UPSTREAM=http://<internal-alb-dns>:80` (or the actual listener port). Keep the frontend's relative `/api/v1` path at build time. No backend private DNS needs to be exposed to the browser.
- Use the actual AWS region. Attach instance profiles for S3, SES and ECR according to least privilege. For EC2 bridge-network containers, require IMDSv2 and configure the response hop limit so the SDK can obtain temporary credentials (typically 2). Do not inject static AWS credentials.
- Bind backend and frontend to the private interface or `0.0.0.0` only when security groups restrict ingress to their respective ALBs. RDS should be private, with port 5432 reachable only from the backend and designated migration host SG. Internal ALB ingress should be from frontend SG, and backend ingress from internal ALB SG. Public ALB terminates HTTPS with ACM; redirect HTTP to HTTPS. For end-to-end encryption, configure HTTPS target groups and upstream separately if required by your security policy.

## RDS TLS

Use RDS endpoints, not IP addresses. Download the AWS RDS CA bundle on each backend and migration host (relative to its Compose file):

```bash
mkdir -p certs
curl --fail --show-error --silent --location https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem -o certs/global-bundle.pem
chmod 644 certs/global-bundle.pem
```

Set `RDS_CA_DIR=./certs` and `TASK_DB_TLS_REQUIRED=true` (default), and do not embed SSL query parameters in either DB URL. Use percent-encoded credentials. The backend uses the supplied CA and node-postgres certificate verification; migrations use Prisma's strict SSL acceptance. Keep CA up to date before RDS certificate rotation. Set `TASK_DB_TLS_REQUIRED=false` only for isolated non-AWS tests. Size `TASK_DB_POOL_MAX` across replicas against the RDS connection limit.

## Deployment sequence

On the migration host, from its configuration directory:

```bash
docker compose --env-file .env config --quiet
docker compose --env-file .env pull
docker compose --env-file .env run --rm migration
```

On the backend host(s), then frontend host(s), from the corresponding configuration directory:

```bash
docker compose --env-file .env config --quiet
docker compose --env-file .env pull
docker compose --env-file .env up -d --wait
docker compose ps
```

Use health checks `/api/health/db` for backend (port 3000) and `/healthz` for frontend (port 80). Do not run the old local Compose stack or PostgreSQL/Redis containers as the cloud application database. The current application does not require a Redis connection; provision ElastiCache only if a later feature uses it or the architecture demonstration requires it.

## Enable the Pro test billing plan

The existing billing implementation intentionally rejects live Stripe keys and live prices, even with `NODE_ENV=production`. Deploying the website to AWS does not turn on real-money charges. Create a recurring USD monthly test Price matching the database plan amount (new default: 9.99 USD). From the backend Compose directory run the one-off command, using the actual test Price ID instead of the placeholder:

```bash
docker compose --env-file .env run --rm --no-deps \
  -e STRIPE_PRO_PRICE_ID=price_REPLACE_ME \
  --entrypoint node backend dist/cloud/configure-stripe-plan.js
```

Configure the Stripe test webhook signing secret and customer portal before activating the billing worker. Do not enable live billing without a separate approved change and real-money payment acceptance tests.

## Acceptance checklist

- RDS schema migrated, TLS verified, migrations repeat with no pending changes.
- Public HTTPS homepage, proxied API and health endpoints are reachable. Swagger is not exposed in production.
- Register/verify email/reset password via real SES (including sandbox identity requirements); login, reload, new tab and logout.
- Workspace invitation, roles, workflow checks, project deletion and private S3 attachments.
- Stripe **test mode** checkout, webhook signature/worker processing, invoice/renewal and customer portal. Use final public HTTPS webhook endpoint.
- Test file transfer and browser sessions when requests reach different backend replicas, and verify ALB target health, backup/restore and logging. Revalidate after setting production credentials.
- Check AWS billing and configure a budget before creating resources; actual AWS costs, certificates, DNS, IAM and availability are not verified by local tests.

For development continue using the existing `scripts/local-app-compose.sh` and localhost:8180. Do not overwrite a working local `.env` with cloud values.
