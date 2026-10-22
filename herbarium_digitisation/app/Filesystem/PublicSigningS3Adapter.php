<?php

namespace App\Filesystem;

use Aws\S3\S3Client;
use Illuminate\Filesystem\AwsS3V3Adapter;
use League\Flysystem\FilesystemAdapter as FlysystemAdapter;
use League\Flysystem\FilesystemOperator;

/**
 * S3 disk whose presigned URLs are signed for the browser-facing endpoint
 * while every read/write still goes through the internal one.
 *
 * Laravel's own temporaryUrl() signs for `endpoint` and only then swaps the
 * host to `temporary_url`. S3-compatible servers (SeaweedFS) verify the
 * signature against the Host header they receive, so the swapped URL is
 * rejected with SignatureDoesNotMatch whenever the two hosts differ (e.g.
 * `seaweedfs:8333` inside Docker vs the server's address in the browser).
 * Presigning is local crypto, so signing with a second client costs nothing.
 */
class PublicSigningS3Adapter extends AwsS3V3Adapter
{
    public function __construct(
        FilesystemOperator $driver,
        FlysystemAdapter $adapter,
        array $config,
        S3Client $client,
        protected S3Client $signingClient,
    ) {
        parent::__construct($driver, $adapter, $config, $client);
    }

    public function temporaryUrl($path, $expiration, array $options = [])
    {
        $command = $this->signingClient->getCommand('GetObject', array_merge([
            'Bucket' => $this->config['bucket'],
            'Key' => $this->prefixer->prefixPath($path),
        ], $options));

        return (string) $this->signingClient
            ->createPresignedRequest($command, $expiration, $options)
            ->getUri();
    }

    public function temporaryUploadUrl($path, $expiration, array $options = [])
    {
        $command = $this->signingClient->getCommand('PutObject', array_merge([
            'Bucket' => $this->config['bucket'],
            'Key' => $this->prefixer->prefixPath($path),
        ], $options));

        $signedRequest = $this->signingClient->createPresignedRequest($command, $expiration, $options);

        return [
            'url' => (string) $signedRequest->getUri(),
            'headers' => $signedRequest->getHeaders(),
        ];
    }
}
