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
