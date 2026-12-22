#!/usr/bin/env bash
# Run already-built images on a dedicated internal network, with disposable PG.
# No production credentials, real AWS calls, host ports, or existing DB volumes.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

SUFFIX="$(openssl rand -hex 6)"
NETWORK="taskflow-prod-$SUFFIX"
DB="$NETWORK-db"
BE="$NETWORK-backend"
FE="$NETWORK-frontend"
PASSWORD="$(openssl rand -hex 24)"
LOG="$(mktemp)"
cleanup() {
    docker rm -f "$FE" "$BE" "$DB" >/dev/null 2>&1 || true
    docker network rm "$NETWORK" >/dev/null 2>&1 || true
    rm -f "$LOG"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

BACKEND_IMAGE=taskflow-backend:prod-check
FRONTEND_IMAGE=taskflow-frontend:prod-check
MIGRATION_IMAGE=taskflow-migration:local
for image in "$BACKEND_IMAGE" "$FRONTEND_IMAGE" "$MIGRATION_IMAGE" postgres:17-alpine; do
    docker image inspect "$image" >/dev/null
done

docker network create --internal "$NETWORK" >/dev/null
docker run --pull never -d --name "$DB" --network "$NETWORK" \
    --tmpfs /var/lib/postgresql/data \
    -e POSTGRES_USER=taskapp -e POSTGRES_PASSWORD="$PASSWORD" \
    -e POSTGRES_DB=taskflow_smoke postgres:17-alpine >/dev/null
for attempt in $(seq 1 30); do
    if docker exec "$DB" pg_isready -h 127.0.0.1 -U taskapp -d taskflow_smoke >/dev/null 2>&1; then break; fi
    sleep 2
done
docker exec "$DB" pg_isready -h 127.0.0.1 -U taskapp -d taskflow_smoke
export DIRECT_URL="postgresql://taskapp:$PASSWORD@$DB:5432/taskflow_smoke"
for attempt in 1 2; do
    docker run --pull never --rm --network "$NETWORK" -e DIRECT_URL \
        -e TASK_DB_TLS_REQUIRED=false "$MIGRATION_IMAGE" | tee -a "$LOG"
done
grep -q 'No pending migrations to apply' "$LOG"
EXPECTED="$(find src/backend/prisma/migrations -mindepth 1 -maxdepth 1 -type d | wc -l)"
ACTUAL="$(docker exec "$DB" psql -U taskapp -d taskflow_smoke -Atc \
    'SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL;')"
test "$ACTUAL" -eq "$EXPECTED"
test "$(docker exec "$DB" psql -U taskapp -d taskflow_smoke -Atc \
    "SELECT count(*) FROM roles WHERE name IN ('Owner','Admin','Member');")" = 3
test "$(docker exec "$DB" psql -U taskapp -d taskflow_smoke -Atc \
    "SELECT count(*) FROM plans WHERE name='Free' AND billing_cycle='monthly' AND is_active;")" = 1
echo "MIGRATIONS AND REFERENCE DATA: PASS"

export DATABASE_URL="$DIRECT_URL"
export JWT_ACCESS_SECRET="$(openssl rand -hex 32)"
export JWT_REFRESH_SECRET="$(openssl rand -hex 32)"
export TASK_FILE_TICKET_SECRET="$(openssl rand -hex 32)"
ORIGIN=https://taskflow.example.invalid

docker run --pull never -d --name "$BE" --network "$NETWORK" --network-alias backend \
    -e DATABASE_URL -e JWT_ACCESS_SECRET -e JWT_REFRESH_SECRET -e TASK_FILE_TICKET_SECRET \
    -e NODE_ENV=production -e PORT=3000 -e TASK_DB_TLS_REQUIRED=false \
    -e TASK_FILE_STORAGE=disabled -e APP_WEB_URL="$ORIGIN" \
    -e AUTH_BROWSER_ORIGINS="$ORIGIN" -e CORS_ORIGINS="$ORIGIN" \
    -e AWS_EC2_METADATA_DISABLED=true -e WEBHOOK_WORKER_ENABLED=false \
    -e STRIPE_SECRET_KEY=sk_test_smoke_only -e STRIPE_WEBHOOK_SECRET=whsec_smoke_only \
    -e SES_FROM_EMAIL=smoke@example.invalid "$BACKEND_IMAGE" >/dev/null

docker run --pull never -d --name "$FE" --network "$NETWORK" --network-alias frontend \
    -e API_UPSTREAM=http://backend:3000 "$FRONTEND_IMAGE" >/dev/null

docker run --pull never --rm --network "$NETWORK" --entrypoint node "$BACKEND_IMAGE" -e '
    const base = "http://frontend";
    const origin = "https://taskflow.example.invalid";
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const check = (condition, message) => { if (!condition) throw Error(message); };
    (async () => {
        let healthy = false;
        for (let i = 0; i < 40; i++) {
            try {
                const r = await fetch(base + "/api/health/db", { signal: AbortSignal.timeout(3000) });
                if (r.ok && (await r.json()).status === "ok") { healthy = true; break; }
            } catch {}
            await sleep(2000);
        }
        check(healthy, "Backend not healthy through frontend proxy");
        check((await fetch(base + "/healthz")).ok, "Nginx health failed");
        check((await fetch(base + "/")).ok, "Frontend failed");
        check((await fetch(base + "/api/v1/auth/browser/refresh", {
            method: "POST", headers: { Origin: origin }
        })).status === 401, "Missing refresh cookie should return 401");
        check((await fetch(base + "/api/v1/auth/browser/refresh", {
            method: "POST", headers: { Origin: "https://wrong.example.invalid" }
        })).status === 403, "Wrong browser origin should return 403");
        check((await fetch("http://backend:3000/swagger")).status === 404, "Swagger exposed");
        console.log("PRODUCTION IMAGE SMOKE: PASS");
    })().catch(e => { console.error(e.message); process.exit(1); });
'
echo "CLOUD PRODUCTION SMOKE: PASS"
