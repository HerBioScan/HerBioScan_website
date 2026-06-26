# Herbarium Digitisation

Laravel-based web application for digitising herbarium specimen records.

---

## Prerequisites

- PHP 8.4+
- Composer
- Node.js + npm
- PostgreSQL (local install **or** Docker)

---

## Setup

### 1. Install dependencies

```bash
composer install
npm install
```

### 2. Configure environment

```bash
cp .env.example .env
php artisan key:generate
```

---

## Running the App

### Local (PostgreSQL installed on your machine)

**Requirements:** PostgreSQL installed and running as a Windows service (starts automatically on boot).

1. Update `.env`:
   ```
   DB_CONNECTION=pgsql
   DB_HOST=127.0.0.1
   DB_PORT=5432
   DB_DATABASE=herbarium_db
   DB_USERNAME=postgres
   DB_PASSWORD=your_postgres_password
   ```

2. Run migrations:
   ```bash
   php artisan migrate:fresh --seed
   ```

3. Start the app:
   ```bash
   npm run build
   php artisan serve
   ```

4. Visit `http://localhost:8000`

---

### Docker (PostgreSQL in a container)

**Requirements:** Docker Desktop installed and running.

This is useful if you want to avoid installing PostgreSQL locally, or if port 5432 is already taken by a local install.

1. Update `.env`:
   ```
   DB_CONNECTION=pgsql
   DB_HOST=127.0.0.1
   DB_PORT=5433
   DB_DATABASE=herbarium_db
   DB_USERNAME=postgres
   DB_PASSWORD=secret
   ```

2. Start the database container:
   ```bash
   cd docker/postgres
   docker-compose up -d
   ```

3. Run migrations (from the project root):
   ```bash
   php artisan migrate:fresh --seed
   ```

4. Start the app:
   ```bash
   npm run build
   php artisan serve
   ```

5. Visit `http://localhost:8000`

To stop the database container:
```bash
cd docker/postgres
docker-compose down
```

---

## Viewing the Database

Use the **Database Client** VS Code extension (by Weijan Chen, `cweijan.vscode-database-client2`) to browse tables directly in VS Code.

| Setting  | Local        | Docker       |
|----------|--------------|--------------|
| Host     | 127.0.0.1    | 127.0.0.1    |
| Port     | 5432         | 5433         |
| Database | herbarium_db | herbarium_db |
| Username | postgres     | postgres     |
| Password | *(your install password)* | secret |
