#!/bin/sh
set -e

: "${DB_HOST:=pgsql}"
: "${DB_PORT:=5432}"
: "${DB_DATABASE:=herbarium_db}"
: "${DB_USERNAME:=postgres}"

echo "Waiting for PostgreSQL ($DB_HOST:$DB_PORT)..."

until pg_isready \
    -h "$DB_HOST" \
    -p "$DB_PORT" \
    -U "$DB_USERNAME" \
    -d "$DB_DATABASE"
do
    echo "PostgreSQL is not ready yet..."
    sleep 2
done

echo "PostgreSQL is ready!"

# Per-container filesystem, so this can't be a one-shot step done by just
# one of the migrate/app/queue/reverb/scheduler containers -- each needs
# its own copy of the symlink. Safe to redo on every boot (no DB/cross-
# container race like a real migration would have).
php artisan storage:link --force || true

exec "$@"