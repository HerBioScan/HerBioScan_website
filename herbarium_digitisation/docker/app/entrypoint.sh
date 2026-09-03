#!/bin/sh
set -e

echo "Waiting for PostgreSQL..."

until pg_isready \
    -h host.docker.internal \
    -p 5433 \
    -U postgres \
    -d herbarium_db
do
    echo "PostgreSQL is not ready yet..."
    sleep 2
done

echo "PostgreSQL is ready!"

# Install dependencies if vendor does not exist
if [ ! -d "vendor" ]; then
    echo "Installing Composer dependencies..."
    composer install --optimize-autoloader
fi

echo "Running database migrations..."
php artisan migrate --force

echo "Creating storage link..."
php artisan storage:link || true

echo "Starting Laravel..."

exec php -S 0.0.0.0:8000 -t public docker/app/router.php