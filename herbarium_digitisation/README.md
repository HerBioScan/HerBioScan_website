# Herbarium Digitisation

Laravel-based web application for digitising herbarium specimen records.

---

## Prerequisites

- PHP 8.2+
- Composer
- Node.js + npm
- PostgreSQL (local install **or** Docker)
- SeaweedFS (object storage — see setup below)

---

## Setup

### 0. Enable PHP extensions (`php.ini`)

A fresh XAMPP PHP ships with every extension disabled, and `composer install` fails without `openssl`. In `C:\xampp\php\php.ini`, remove the leading `;` from:

```ini
extension=curl
extension=fileinfo
extension=gd
extension=mbstring
extension=exif        ; after mbstring
extension=openssl
extension=pdo_pgsql
extension=pgsql
extension=zip
```

If you run the server with bare `php artisan serve` (not `composer serve` / `composer dev`, which pass these flags themselves), also set `upload_max_filesize = 500M`, `post_max_size = 500M`, `memory_limit = 1024M` and `max_execution_time = 300`. Reopen your terminal and restart running PHP processes, then check with `php -m` and `composer check-platform-reqs`.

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

### Option A — Local PostgreSQL

#### 1. Install PostgreSQL

Download and install from [postgresql.org/download/windows](https://www.postgresql.org/download/windows/). During setup:

- Set a password for the `postgres` superuser — remember this
- Keep the default port `5432`
- Install **pgAdmin 4** when offered

PostgreSQL runs as a Windows service and starts automatically on boot — no need to start it manually.

#### 2. Create the database

Open **pgAdmin 4**, then in the left panel:

- Expand **Servers** → right-click the **PostgreSQL** server entry → **Register > Server** if not already connected
- Fill in the **Connection** tab: host `127.0.0.1`, port `5432`, username `postgres`, and your install password
- Once connected, right-click **Databases** → **Create > Database**, name it `herbarium_db`

#### 3. Enable the PHP PostgreSQL extensions

Open `C:\xampp\php\php.ini` (or wherever your PHP is installed) and find these two lines. Remove the leading `;` from both:

```ini
;extension=pdo_pgsql   →   extension=pdo_pgsql
;extension=pgsql       →   extension=pgsql
```

Close and reopen your terminal after saving — no Apache restart needed when using `php artisan serve`.

Verify the extensions loaded:

```bash
php -m | grep pgsql
```

Both `pgsql` and `pdo_pgsql` should appear in the output.

#### 4. Update `.env`

```
DB_CONNECTION=pgsql
DB_HOST=127.0.0.1
DB_PORT=5432
DB_DATABASE=herbarium_db
DB_USERNAME=postgres
DB_PASSWORD=your_postgres_install_password
```

#### 5. Run migrations

```bash
php artisan migrate:fresh --seed
```

> `migrate:fresh` drops `sheet_thumbnail_path`/`photo_thumbnail_path` along
> with every other table. Re-seeding brings the image paths back but not the
> thumbnail links, so follow this with [Regenerating herbarium
> thumbnails](#regenerating-herbarium-thumbnails) every time, not just on a
> first-time setup — otherwise the homepage gallery comes back empty even
> though the images are still on SeaweedFS.

#### 6. Start the app

```bash
npm run build
php artisan serve
```

Visit `http://localhost:8000`

---

### Option B — Docker (PostgreSQL in a container)

Use this if you don't want to install PostgreSQL locally, or if port 5432 is already taken by a local install.

**Requirements:** Docker Desktop installed and running.

#### 1. Start the database container

```bash
cd docker/postgres
docker-compose up -d
```

The container uses port `5433` on your machine (to avoid clashing with any local PostgreSQL on `5432`).

#### 2. Enable the PHP PostgreSQL extensions

Same as Option A step 3 — open `php.ini` and uncomment:

```ini
extension=pdo_pgsql
extension=pgsql
```

Close and reopen your terminal after saving.

#### 3. Update `.env`

```
DB_CONNECTION=pgsql
DB_HOST=127.0.0.1
DB_PORT=5433
DB_DATABASE=herbarium_db
DB_USERNAME=postgres
DB_PASSWORD=secret
```

#### 4. Run migrations

```bash
php artisan migrate:fresh --seed
```

> Same caveat as Option A step 5: this drops the thumbnail link columns, so
> follow it with [Regenerating herbarium
> thumbnails](#regenerating-herbarium-thumbnails) every time, not just once.

#### 5. Start the app

```bash
npm run build
php artisan serve
```

Visit `http://localhost:8000`

To stop the database container:

```bash
cd docker/postgres
docker-compose down
```

---

## SeaweedFS (Object Storage)

The app stores all media (herbarium sheet images, thumbnails, uploads, heatmaps, profile photos) in SeaweedFS — an S3-compatible object store. Files are served via signed, expiring URLs and are never directly accessible from the web root.

### Why not `public/storage/`?

Files in `public/storage/` are served directly by the web server with no authentication. Anyone who can reach the server can enumerate and download all files. SeaweedFS serves files only via short-lived signed URLs generated by Laravel, so access is tied to authenticated app sessions.

### Local development setup

**1. Download SeaweedFS**

Download the Windows binary from the [SeaweedFS releases page](https://github.com/seaweedfs/seaweedfs/releases). Extract `weed.exe` to `C:\seaweedfs\`.

**2. Create the credentials config**

Create `C:\seaweedfs\s3.json`:

```json
{
    "identities": [
        {
            "name": "herbarium",
            "credentials": [
                {
                    "accessKey": "herbarium_access",
                    "secretKey": "herbarium_secret_key_change_this"
                }
            ],
            "actions": ["Admin", "Read", "Write"]
        }
    ]
}
```

**3. Start SeaweedFS**

`-dir` below must already exist — this build of `weed.exe` does not create it automatically and fails immediately (`Check Meta Folder ... Writable: ... The system cannot find the file specified`) if it's missing. Since `weed.exe` runs in its own window, this crash is easy to miss — it opens and closes within about a second, so `start-dev.ps1`'s stack looks like it started fine even when SeaweedFS didn't. Create it once, it persists across restarts:

```powershell
mkdir C:\seaweedfs\data
```

```powershell
C:\seaweedfs\weed.exe server -filer -s3 -s3.config=C:\seaweedfs\s3.json -dir=C:\seaweedfs\data -volume.port=8081 -master.port=9333 -filer.port=8888 -s3.port=8333
```

> Ports 9000 and 9001 are reserved for the Herbascan and IQC microservices. SeaweedFS uses 8333 (S3 API) and 8888 (filer UI).

Leave this running. The filer web UI is available at `http://localhost:8888`.

**4. Install the Laravel S3 package**

```bash
composer require league/flysystem-aws-s3-v3
```

**5. Add to `.env`**

```
AWS_ACCESS_KEY_ID=herbarium_access
AWS_SECRET_ACCESS_KEY=herbarium_secret_key_change_this
AWS_DEFAULT_REGION=us-east-1
AWS_BUCKET=herbarium
AWS_ENDPOINT=http://localhost:8333
AWS_USE_PATH_STYLE_ENDPOINT=true
DIGITISATION_OUTPUTS_DISK=s3
```

**6. Create the bucket and migrate existing files**

```bash
php artisan tinker
```

```php
Storage::disk('s3')->getClient()->createBucket(['Bucket' => 'herbarium']);
exit
```

Then run the migration to copy any existing files from `public/storage/` into SeaweedFS:

```bash
php artisan storage:migrate-to-s3 --dry-run   # preview first
php artisan storage:migrate-to-s3              # then run for real
```

### Regenerating herbarium thumbnails

Run this after adding new originals to SeaweedFS under `herbarium-sheets/originals/` or `field-photos/originals/` — **and after every `migrate:fresh --seed`**, not just then. A fresh migrate wipes `sheet_thumbnail_path`/`photo_thumbnail_path` even though the actual original and thumbnail files are untouched on SeaweedFS (they're a separate object store, not part of the Postgres reset), so the new rows need re-linking to what's already there:

```bash
php artisan herbarium:generate-thumbnails
php artisan herbarium:generate-thumbnails --force   # overwrite existing
```

This also writes `sheet_thumbnail_path`/`photo_thumbnail_path` back onto any DB row whose `sheet_original_path`/`photo_original_path` matches a processed file — there's no separate linking command. `HerbariumSheetsSeeder`/`FieldPhotosSeeder` set the `*_original_path` columns themselves from `app/Console/util/seeder_image_mapping.csv` at seed time.

If it fails partway with `Allowed memory size of 134217728 bytes exhausted` (`BinaryImageDecoder.php`), PHP is still running the stock 128M `memory_limit` instead of the `1024M` from [PHP configuration](#0-enable-php-extensions-phpini) — reopen your terminal after that `php.ini` edit, or bypass it once with `php -d memory_limit=-1 artisan herbarium:generate-thumbnails`.

---

## Species Distribution Models (SDM)

See the root [`README.md`](../README.md#species-distribution-models-sdm) — "Species Distribution Models (SDM)" — for how to get the pipeline outputs from a teammate, configure `.env`, and publish/view the suitability layers on `/species-distribution`, the specimen-detail inset, and the `/map` overlay toggle.

---

## Viewing the Database

Use the **Database Client** VS Code extension (by Weijan Chen, `cweijan.vscode-database-client2`) to browse tables directly in VS Code.

| Setting  | Local                     | Docker       |
| -------- | ------------------------- | ------------ |
| Host     | 127.0.0.1                 | 127.0.0.1    |
| Port     | 5432                      | 5433         |
| Database | herbarium_db              | herbarium_db |
| Username | postgres                  | postgres     |
| Password | _(your install password)_ | secret       |
