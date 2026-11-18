# PHP + Node frontend build
FROM php:8.5.12-cli AS frontend

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    git \
    unzip \
    libpq-dev \
    libpng-dev \
    libzip-dev \
    libonig-dev \
    && docker-php-ext-install \
        pdo \
        pdo_pgsql \
        zip \
        gd \
        mbstring \
    && curl -fsSL https://deb.nodesource.com/setup_20.x | bash - \
    && apt-get install -y --no-install-recommends nodejs \
    && rm -rf /var/lib/apt/lists/*

# Install Composer
COPY --from=composer:latest /usr/bin/composer /usr/bin/composer

WORKDIR /var/www/html

COPY . .

# Install Laravel dependencies first (--no-dev: pest/pint/sail/boost/pail/
# faker/mockery are dev-only tooling, not needed to run the app)
RUN composer install --optimize-autoloader --no-dev

# Install frontend dependencies
RUN npm ci

# Build frontend
# .env is not in the build context (.dockerignore), so the browser's Reverb key has to
# come in as a build arg or Echo is disabled ("Realtime disabled" in the console).
# The key is required; host/port/scheme are optional and, when empty, default to the
# page's own hostname, 8080 and http. Set them (root .env) when Reverb is served over
# HTTPS, e.g. through Tailscale Serve, so the browser opens wss:// instead.
# The key is Reverb's public key (the browser sends it), not REVERB_APP_SECRET.
ARG VITE_REVERB_APP_KEY=
ARG VITE_REVERB_HOST=
ARG VITE_REVERB_PORT=
ARG VITE_REVERB_SCHEME=
# Browser-tab title. .env is not copied into the image (.dockerignore), so without this the bundle falls back to the default.
ARG VITE_APP_NAME=HerbaScan
ENV VITE_APP_NAME=${VITE_APP_NAME} \
    VITE_REVERB_APP_KEY=${VITE_REVERB_APP_KEY} \
    VITE_REVERB_HOST=${VITE_REVERB_HOST} \
    VITE_REVERB_PORT=${VITE_REVERB_PORT} \
    VITE_REVERB_SCHEME=${VITE_REVERB_SCHEME}
RUN npm run build


# Laravel application
FROM php:8.5.12-cli

# No git/curl/composer here -- nothing at runtime shells out to them;
# vendor/ is already fully resolved via composer.lock in the frontend stage.
RUN apt-get update && apt-get install -y --no-install-recommends \
    zip \
    unzip \
    libpq-dev \
    libpng-dev \
    libjpeg-dev \
    libzip-dev \
    libonig-dev \
    postgresql-client \
    && docker-php-ext-configure gd --with-jpeg \
    && docker-php-ext-install \
        pdo \
        pdo_pgsql \
        pgsql \
        zip \
        gd \
        mbstring \
        pcntl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /var/www/html

# Copy Laravel application
COPY . .

# Copy Composer dependencies from frontend stage
COPY --from=frontend /var/www/html/vendor ./vendor

# Copy frontend build
COPY --from=frontend /var/www/html/public/build ./public/build

# Host's bootstrap/cache/*.php (excluded above) was generated against a
# full dev+prod composer install -- regenerate against this image's
# actual --no-dev vendor so it doesn't reference packages that were
# never installed here.
RUN php artisan package:discover --ansi

# PHP defaults (2M upload / 8M post) reject real sheet scans; docker/app/uploads.ini
# raises them. It was in the repo but never installed.
RUN cp docker/app/uploads.ini /usr/local/etc/php/conf.d/uploads.ini

# Hide the PHP version header (expose_php=Off).
RUN cp docker/app/security.ini /usr/local/etc/php/conf.d/security.ini

# Make entrypoint executable
RUN chmod +x docker/app/entrypoint.sh

# Run as www-data (non-root). It needs write access to storage/ (logs,
# framework cache, bind-mounted storage/app), bootstrap/cache, and public/
# (entrypoint's storage:link creates public/storage).
RUN mkdir -p uploads \
    && chown -R www-data:www-data storage bootstrap/cache public uploads

USER www-data

EXPOSE 8000

ENTRYPOINT ["docker/app/entrypoint.sh"]
CMD ["php", "-S", "0.0.0.0:8000", "-t", "public", "docker/app/router.php"]