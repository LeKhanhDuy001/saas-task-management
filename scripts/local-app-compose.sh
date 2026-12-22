#!/usr/bin/env bash

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

cd "$ROOT"

test -f src/backend/.env
test -f docker-compose.override.yml
test "$(id -u)" -ne 0

CONFIG=$(
    cd src/backend

    DOTENV_CONFIG_QUIET=true node -r dotenv/config <<'JS'
const { createHash } = require('node:crypto');
const { tmpdir } = require('node:os');
const { resolve, join } = require('node:path');

let url;

try {
    url = new URL(process.env.DATABASE_URL ?? '');
} catch {
    throw new Error('Invalid local DATABASE_URL');
}

if (
    !['postgresql:', 'postgres:'].includes(url.protocol) ||
    !['localhost', '127.0.0.1'].includes(url.hostname) ||
    url.port !== '5433' ||
    url.pathname !== '/saas_task'
) {
    throw new Error('Expected local PostgreSQL on port 5433');
}

function namespace(address) {
    return createHash('sha256')
        .update(address.host + address.pathname)
        .digest('hex');
}

const hostDir = resolve(
    process.env.TASK_FILES_DIR ||
        join(tmpdir(), 'saas-task-files'),
    namespace(url)
);

url.hostname = 'postgres';
url.port = '5432';

console.log(url.toString());
console.log(hostDir);
console.log(namespace(url));
JS
)

mapfile -t VALUES <<< "$CONFIG"

test "${#VALUES[@]}" -eq 3

export TASKFLOW_CONTAINER_DATABASE_URL="${VALUES[0]}"
export TASKFLOW_LOCAL_FILES_DIR="${VALUES[1]}"
export TASKFLOW_FILES_NAMESPACE="${VALUES[2]}"

export TASKFLOW_LOCAL_UID="$(id -u)"
export TASKFLOW_LOCAL_GID="$(id -g)"

umask 077

mkdir -p "$TASKFLOW_LOCAL_FILES_DIR"

exec docker compose \
    -f docker-compose.yml \
    -f docker-compose.override.yml \
    -f docker-compose.app.yml \
    "$@"
