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

exec weed server \
    -dir=/data \
    -filer \
    -s3 \
    -s3.config=/etc/seaweedfs/s3.json \
    -s3.port=8333 \
    -master.port=9333 \
    -filer.port=8888 \
    -volume.port=8081 \
    -volume.max=20 \
    -ip.bind=0.0.0.0