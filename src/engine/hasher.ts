import type { BulletState, EntityState, HashableState } from '../types/simulation';

const FNV1A_32_OFFSET_BASIS = 0x811c9dc5;
const FNV1A_32_PRIME = 0x01000193;

function formatNumber(value: number): string {
  return value === 0 ? '0' : String(value);
}

function serializeEntity(entity: EntityState): string {
  return `{"x":${formatNumber(entity.x)},"y":${formatNumber(entity.y)},"vx":${formatNumber(entity.vx)},"vy":${formatNumber(entity.vy)},"hp":${formatNumber(entity.hp)},"cooldown":${formatNumber(entity.cooldown)}}`;
}

function serializeBullet(bullet: BulletState): string {
  return `{"x":${formatNumber(bullet.x)},"y":${formatNumber(bullet.y)},"vx":${formatNumber(bullet.vx)},"vy":${formatNumber(bullet.vy)}}`;
}

/**
 * Deterministically serializes `{ p1, p2, bullets, rngState }` in a strict fixed key order,
 * independent of JavaScript object property insertion order.
 */
export function serializeState(state: HashableState): string {
  const bullets = state.bullets;
  const len = bullets.length;
  if (len === 0) {
    return `{"p1":${serializeEntity(state.p1)},"p2":${serializeEntity(state.p2)},"bullets":[],"rngState":${formatNumber(state.rngState)}}`;
  }

  let bulletsSerialized = serializeBullet(bullets[0]);
  for (let i = 1; i < len; i += 1) {
    bulletsSerialized += ',' + serializeBullet(bullets[i]);
  }

  return `{"p1":${serializeEntity(state.p1)},"p2":${serializeEntity(state.p2)},"bullets":[${bulletsSerialized}],"rngState":${formatNumber(state.rngState)}}`;
}

/**
 * Deterministically serializes arbitrary nested JSON-like values with sorted object keys.
 * Useful when hashing external game state payloads in Pro Mode.
 */
export function serializeCanonicalValue(value: unknown): string {
  if (value === null || value === undefined) {
    return 'null';
  }
  if (typeof value === 'number') {
    return formatNumber(value);
  }
  if (typeof value === 'boolean') {
    return value ? 'true' : 'false';
  }
  if (typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    let out = '[';
    for (let i = 0; i < value.length; i += 1) {
      if (i > 0) out += ',';
      out += serializeCanonicalValue(value[i]);
    }
    return out + ']';
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    let out = '{';
    let first = true;
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      const fieldVal = record[key];
      if (fieldVal === undefined) continue;
      if (!first) out += ',';
      first = false;
      out += JSON.stringify(key) + ':' + serializeCanonicalValue(fieldVal);
    }
    return out + '}';
  }
  return JSON.stringify(String(value));
}

/**
 * Synchronous 32-bit FNV-1a hash over UTF-8 bytes of `input`.
 * Returns an 8-character lowercase hexadecimal string (e.g., `"a8f29c01"`).
 */
export function fnv1a32(input: string): string {
  let hash = FNV1A_32_OFFSET_BASIS;
  const len = input.length;

  for (let i = 0; i < len; i += 1) {
    let code = input.charCodeAt(i);

    if (code < 0x80) {
      hash ^= code;
      hash = Math.imul(hash, FNV1A_32_PRIME);
    } else if (code < 0x800) {
      hash ^= 0xc0 | (code >> 6);
      hash = Math.imul(hash, FNV1A_32_PRIME);
      hash ^= 0x80 | (code & 0x3f);
      hash = Math.imul(hash, FNV1A_32_PRIME);
    } else if (
      code >= 0xd800 &&
      code <= 0xdbff &&
      i + 1 < len &&
      input.charCodeAt(i + 1) >= 0xdc00 &&
      input.charCodeAt(i + 1) <= 0xdfff
    ) {
      const next = input.charCodeAt(i + 1);
      i += 1;
      code = 0x10000 + (((code & 0x3ff) << 10) | (next & 0x3ff));
      hash ^= 0xf0 | (code >> 18);
      hash = Math.imul(hash, FNV1A_32_PRIME);
      hash ^= 0x80 | ((code >> 12) & 0x3f);
      hash = Math.imul(hash, FNV1A_32_PRIME);
      hash ^= 0x80 | ((code >> 6) & 0x3f);
      hash = Math.imul(hash, FNV1A_32_PRIME);
      hash ^= 0x80 | (code & 0x3f);
      hash = Math.imul(hash, FNV1A_32_PRIME);
    } else {
      hash ^= 0xe0 | (code >> 12);
      hash = Math.imul(hash, FNV1A_32_PRIME);
      hash ^= 0x80 | ((code >> 6) & 0x3f);
      hash = Math.imul(hash, FNV1A_32_PRIME);
      hash ^= 0x80 | (code & 0x3f);
      hash = Math.imul(hash, FNV1A_32_PRIME);
    }
  }

  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Computes a deterministic 8-character hex FNV-1a fingerprint of `{ p1, p2, bullets, rngState }`.
 */
export function hashState(state: HashableState): string {
  const serialized = serializeState(state);
  let hash = FNV1A_32_OFFSET_BASIS;
  const len = serialized.length;
  for (let i = 0; i < len; i += 1) {
    hash ^= serialized.charCodeAt(i);
    hash = Math.imul(hash, FNV1A_32_PRIME);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
