export type SubscriptionStatus =
  | 'pending_activation'
  | 'trial'
  | 'active'
  | 'expired'
  | 'suspended'
  | 'revoked';

export type CodeKind = 'trial' | 'paid' | 'renewal';
export type CodeStatus = 'unused' | 'redeemed' | 'revoked';
export type Locale = 'ar' | 'ku' | 'en';

export interface PlanSummary {
  id: string;
  slug: string;
  name_ar: string;
  name_ku: string | null;
  name_en: string | null;
  features: string[];
}

/** Licence state as computed by the server (server time only). */
export interface Entitlement {
  license_id: string; // public id, e.g. IQ-1A2B3C4D (safe to show)
  subscriber_ref: number; // "رقم المشترك"
  subscriber_name: string | null;
  subscriber_phone: string | null;
  status: SubscriptionStatus;
  has_access: boolean;
  in_grace: boolean;
  is_trial: boolean;
  starts_at: string | null;
  ends_at: string | null;
  access_ends_at: string | null;
  server_time: string;
  max_devices: number;
  plan: PlanSummary;
}

export interface DeviceInfo {
  /** SHA-256 hex of (ANDROID_ID + app salt), computed on the device. */
  id_hash: string;
  platform?: 'android' | 'android_automotive';
  manufacturer?: string;
  model?: string;
  os_version?: string;
  app_version?: string;
}

export interface ActivateRequest {
  code: string;
  device: DeviceInfo;
  /** base64 SPKI of an EC P-256 key generated in Android Keystore (optional). */
  public_key?: string;
  /** ms since epoch (device clock) — only used to bind the signature, never for licensing. */
  timestamp?: number;
  /** base64 DER ECDSA-SHA256 signature of the canonical activation message. */
  signature?: string;
  /** Play Integrity token (standard request) — optional. */
  integrity_token?: string;
}

export interface RefreshRequest {
  refresh_token: string;
  device: Pick<DeviceInfo, 'id_hash' | 'app_version'>;
  timestamp?: number;
  signature?: string;
}

export interface TokenBundle {
  access_token: string;
  access_expires_at: string;
  refresh_token: string;
  refresh_expires_at: string;
  /** Signed short-lived licence for offline use (EdDSA JWS). */
  offline_license: string;
}

export interface ActivateResponse extends TokenBundle {
  ok: true;
  event: 'activated' | 'renewed' | 'reinstalled' | 'device_added';
  entitlement: Entitlement;
}

export interface LicenseResponse {
  ok: true;
  entitlement: Entitlement;
  offline_license: string;
}

export interface ApiErrorBody {
  ok: false;
  error: string;
  message: string;
  retry_after_seconds?: number;
  license_id?: string;
}

/** Claims inside the offline licence JWS (verified on device with the public key). */
export interface OfflineLicenseClaims {
  iss: string;
  aud: string;
  typ: 'iqc_offline';
  sub: string; // licence public id
  sid: string; // device session id
  dih: string; // client device id hash — the app checks it matches itself
  st: SubscriptionStatus;
  acc: boolean; // has access
  ends: number | null; // access end (incl. grace), seconds since epoch
  srv: number; // server time at issue, seconds
  feat: string[];
  iat: number;
  exp: number;
}
