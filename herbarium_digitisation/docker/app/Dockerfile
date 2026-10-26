# PHP + Node frontend build
FROM php:8.2-cli AS frontend

RUN apt-get update && apt-get install -y \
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
    && apt-get install -y nodejs \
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
# Only the key: host/port/scheme default to the page's own hostname, 8080 and http.
# The key is Reverb's public key (the browser sends it), not REVERB_APP_SECRET.
ARG VITE_REVERB_APP_KEY=
ENV VITE_REVERB_APP_KEY=${VITE_REVERB_APP_KEY}
RUN npm run build


# Laravel application
FROM php:8.2-cli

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

# Make entrypoint executable
RUN chmod +x docker/app/entrypoint.sh

EXPOSE 8000

ENTRYPOINT ["docker/app/entrypoint.sh"]
CMD ["php", "-S", "0.0.0.0:8000", "-t", "public", "docker/app/router.php"]