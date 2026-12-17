import { SignJWT, jwtVerify } from 'jose';
import type { OfflineLicenseClaims, SubscriptionStatus } from '@iq-carplay/shared';
import type { ApiConfig } from '../config';
import { bytesToBase64Url, hmacSha256Hex, randomBytes } from './encoding';

/**
 * Access token: EdDSA (Ed25519) JWT, short-lived (default 15 min).
 * Refresh token: 256-bit random, stored only as HMAC, rotated on every use.
 * Offline licence: EdDSA JWS the app verifies with the embedded PUBLIC key
 * (no secret inside the APK) — valid for a few days without internet.
 */

export const ACCESS_AUDIENCE = 'iqc-app';
export const OFFLINE_AUDIENCE = 'iqc-offline';

export interface AccessClaims {
  sub: string; // licence uuid
  sid: string; // device session id
  lic: string; // licence public id
  dih: string; // client device id hash
}

export async function issueAccessToken(
  cfg: ApiConfig,
  claims: AccessClaims,
  now: Date,
): Promise<{ token: string; expiresAt: string }> {
  const iat = Math.floor(now.getTime() / 1000);
  const exp = iat + cfg.accessTtlSeconds;
  const token = await new SignJWT({ typ: 'iqc_access', sid: claims.sid, lic: claims.lic, dih: claims.dih })
    .setProtectedHeader({ alg: 'EdDSA', kid: cfg.signingKeyId })
    .setIssuer(cfg.issuer)
    .setAudience(ACCESS_AUDIENCE)
    .setSubject(claims.sub)
    .setIssuedAt(iat)
    .setExpirationTime(exp)
    .sign(cfg.signingPrivateKey);
  return { token, expiresAt: new Date(exp * 1000).toISOString() };
}

export async function verifyAccessToken(cfg: ApiConfig, token: string, now?: Date): Promise<AccessClaims | null> {
  try {
    const { payload } = await jwtVerify(token, cfg.signingPublicKey, {
      issuer: cfg.issuer,
      audience: ACCESS_AUDIENCE,
      algorithms: ['EdDSA'],
      currentDate: now,
    });
    if (payload.typ !== 'iqc_access' || typeof payload.sub !== 'string') return null;
    const { sid, lic, dih } = payload as Record<string, unknown>;
    if (typeof sid !== 'string' || typeof lic !== 'string' || typeof dih !== 'string') return null;
    return { sub: payload.sub, sid, lic, dih };
  } catch {
    return null;
  }
}

export interface EntitlementForToken {
  license_id: string;
  status: SubscriptionStatus;
  has_access: boolean;
  access_ends_at: string | null;
  server_time: string;
  plan: { features: string[] };
}

export async function issueOfflineLicense(
  cfg: ApiConfig,
  ent: EntitlementForToken,
  sessionId: string,
  deviceIdHash: string,
  offlineHours: number,
  now: Date,
): Promise<string> {
  const iat = Math.floor(now.getTime() / 1000);
  const ends = ent.access_ends_at ? Math.floor(Date.parse(ent.access_ends_at) / 1000) : null;
  let exp = iat + offlineHours * 3600;
  if (ent.has_access && ends !== null) exp = Math.min(exp, ends);
  if (exp <= iat) exp = iat + 60;

  const claims: Omit<OfflineLicenseClaims, 'iss' | 'aud' | 'iat' | 'exp' | 'sub'> = {
    typ: 'iqc_offline',
    sid: sessionId,
    dih: deviceIdHash,
    st: ent.status,
    acc: ent.has_access,
    ends,
    srv: Math.floor(Date.parse(ent.server_time) / 1000),
    feat: ent.plan.features ?? [],
  };

  return new SignJWT({ ...claims })
    .setProtectedHeader({ alg: 'EdDSA', kid: cfg.signingKeyId, typ: 'JWT' })
    .setIssuer(cfg.issuer)
    .setAudience(OFFLINE_AUDIENCE)
    .setSubject(ent.license_id)
    .setIssuedAt(iat)
    .setExpirationTime(exp)
    .sign(cfg.signingPrivateKey);
}

export function generateRefreshToken(): string {
  return bytesToBase64Url(randomBytes(32));
}

export function hashRefreshToken(cfg: ApiConfig, token: string): Promise<string> {
  return hmacSha256Hex(cfg.tokenPepper, `refresh:${token}`);
}
