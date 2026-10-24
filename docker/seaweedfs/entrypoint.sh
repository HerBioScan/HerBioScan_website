#!/bin/sh
set -e

mkdir -p /etc/seaweedfs

cat > /etc/seaweedfs/s3.json <<JSON
{
    "identities": [
        {
            "name": "herbarium",
            "credentials": [
                {
                    "accessKey": "${AWS_ACCESS_KEY_ID}",
                    "secretKey": "${AWS_SECRET_ACCESS_KEY}"
                }
            ],
            "actions": ["Admin", "Read", "Write"]
        }
    ]
}
JSON

# Newer SeaweedFS releases always initialise an internal IAM/STS module for
# the S3 server, even for plain static-key auth like the identity above - if
# it can't find a signing key for that module, IAM fails to load entirely and
# every S3 request gets rejected (not just AssumeRole/STS flows). Setting this
# makes SeaweedFS derive that signing key automatically; reusing the existing
# secret means there's nothing new to configure.
export WEED_S3_SSE_KEK_PASSPHRASE="${WEED_S3_SSE_KEK_PASSPHRASE:-$AWS_SECRET_ACCESS_KEY}"

weed server \
    -dir=/data \
    -filer \
    -s3 \
    -s3.config=/etc/seaweedfs/s3.json \
    -s3.port=8333 \
    -master.port=9333 \
    -filer.port=8888 \
    -volume.port=8081 \
    -volume.max=20 \
    -ip.bind=0.0.0.0 &
WEED_PID=$!

# First-time setup: an S3 bucket is just a directory under the filer's
# /buckets path (SeaweedFS treats any top-level dir there as a bucket), so
# creating it here means a fresh seaweed-data volume is immediately usable
# without the manual `php artisan tinker` -> createBucket step in the README.
# Safe to redo on every boot: POSTing an existing directory is a no-op.
BUCKET="${AWS_BUCKET:-herbarium}"
until curl -sf -o /dev/null "http://127.0.0.1:8888/"; do
    sleep 1
done
curl -sf -X POST -o /dev/null "http://127.0.0.1:8888/buckets/${BUCKET}/" \
    && echo "SeaweedFS bucket '${BUCKET}' ready" \
    || echo "SeaweedFS bucket '${BUCKET}' setup failed (continuing)"

wait "$WEED_PID"