import { createHmac } from 'node:crypto';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

// RFC 6238 TOTP (SHA-1, 6 digits, 30s) from a base32 secret: what Fortify verifies.
export function totp(secretBase32: string, now = Date.now()): string {
    let bits = '';
    for (const ch of secretBase32.replace(/=+$/, '').toUpperCase()) {
        bits += B32.indexOf(ch).toString(2).padStart(5, '0');
    }
    const key = Buffer.from(
        bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)),
    );

    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.floor(now / 30_000)));
    const h = createHmac('sha1', key).update(counter).digest();
    const o = h[h.length - 1] & 0xf;
    const n = (h.readUInt32BE(o) & 0x7fffffff) % 1_000_000;

    return String(n).padStart(6, '0');
}

// otpauth://totp/Label?secret=XXXX&issuer=... -> XXXX
export const secretFromOtpauth = (url: string) =>
    new URL(url).searchParams.get('secret')!;
