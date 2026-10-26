<?php

namespace App\Support;

/**
 * Header Laravel sends to a Python microservice (currently AI identification)
 * so it can tell Laravel apart from anyone else who can reach its port.
 *
 * The key comes from config('services.<service>.api_key'). When it is empty the
 * header is omitted, and a service started without its key accepts the request,
 * so an unconfigured dev stack keeps working exactly as before.
 */
class ServiceToken
{
    public const HEADER = 'X-Service-Token';

    /**
     * @param  string  $service  Key under config('services'), e.g. 'image_quality_check'
     * @return array<string, string>
     */
    public static function headers(string $service): array
    {
        $key = trim((string) config("services.{$service}.api_key", ''));

        return $key === '' ? [] : [self::HEADER => $key];
    }
}
