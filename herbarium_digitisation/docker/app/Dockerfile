# PHP + Node frontend build
FROM php:8.4-cli AS frontend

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

# Install Laravel dependencies first
RUN composer install --optimize-autoloader

# Install frontend dependencies
RUN npm ci

# Build frontend
RUN npm run build


# Laravel application
FROM php:8.4-cli

RUN apt-get update && apt-get install -y \
    git \
    curl \
    zip \
    unzip \
    libpq-dev \
    libpng-dev \
    libzip-dev \
    libonig-dev \
    postgresql-client \
    && docker-php-ext-install \
        pdo \
        pdo_pgsql \
        zip \
        gd \
        mbstring \
    && rm -rf /var/lib/apt/lists/*

# Install Composer
COPY --from=composer:latest /usr/bin/composer /usr/bin/composer

WORKDIR /var/www/html

# Copy Laravel application
COPY . .

# Copy Composer dependencies from frontend stage
COPY --from=frontend /var/www/html/vendor ./vendor

# Copy frontend build
COPY --from=frontend /var/www/html/public/build ./public/build

# Upload limits (php:*-cli ships none, so defaults would be 2 MB / 8 MB)
COPY docker/app/uploads.ini /usr/local/etc/php/conf.d/uploads.ini

# Make entrypoint executable
RUN chmod +x docker/app/entrypoint.sh

EXPOSE 8000

ENTRYPOINT ["docker/app/entrypoint.sh"]