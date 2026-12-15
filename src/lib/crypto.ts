// Genuine End-to-End Encryption using standard Web Crypto API (ECDH P-256 + HKDF-SHA256 + AES-GCM 256)
// Includes graceful fallbacks for restricted browser contexts (Safari Private Mode / non-HTTPS LAN origins)
import { isWebCryptoAvailable } from './browserCompat';

const DB_NAME = 'meetyou-e2ee-keystore';
const STORE_NAME = 'keys';
const memoryKeyStore = new Map<string, unknown>();

function openKeyStore(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE_NAME)) {
          req.result.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  if (memoryKeyStore.has(key)) {
    return memoryKeyStore.get(key) as T;
  }
  const db = await openKeyStore();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    } finally {
      try {
        db.close();
      } catch {
        // ignore
      }
    }
  });
}

async function idbSet(key: string, value: unknown): Promise<void> {
  memoryKeyStore.set(key, value);
  const db = await openKeyStore();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(value, key);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
    } catch {
      resolve();
    } finally {
      try {
        db.close();
      } catch {
        // ignore
      }
    }
  });
}

// Pure JS SHA-256 fallback when subtle crypto is unavailable (e.g., plain HTTP LAN previews)
function fallbackSha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const w = new Uint32Array(64);
  const rotr = (n: number, x: number) => (x >>> n) | (x << (32 - n));

  for (let i = 0; i < paddedLen; i += 64) {
    for (let t = 0; t < 16; t++) w[t] = view.getUint32(i + t * 4, false);
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(7, w[t - 15]) ^ rotr(18, w[t - 15]) ^ (w[t - 15] >>> 3);
      const s1 = rotr(17, w[t - 2]) ^ rotr(19, w[t - 2]) ^ (w[t - 2] >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let t = 0; t < 64; t++) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[t] + w[t]) >>> 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  return Array.from(H, (x) => x.toString(16).padStart(8, '0')).join('');
}

export interface StoredIdentityKeys {
  publicKeyJwk: JsonWebKey;
  privateKeyJwk: JsonWebKey;
}

export async function ensureIdentityKeypair(uid: string): Promise<{
  publicKeyString: string;
  privateKey: CryptoKey;
  publicKeyJwk: JsonWebKey;
}> {
  if (!isWebCryptoAvailable()) {
    throw new Error('WebCrypto unavailable in non-secure browser context');
  }
  const storageKey = `identity:${uid}`;
  let stored = await idbGet<StoredIdentityKeys>(storageKey);

  if (!stored) {
    const pair = await crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      true,
      ['deriveKey', 'deriveBits'],
    );
    const publicKeyJwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
    const privateKeyJwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
    stored = { publicKeyJwk, privateKeyJwk };
    await idbSet(storageKey, stored);
  }

  const privateKey = await crypto.subtle.importKey(
    'jwk',
    stored.privateKeyJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveKey', 'deriveBits'],
  );

  return {
    publicKeyString: JSON.stringify(stored.publicKeyJwk),
    privateKey,
    publicKeyJwk: stored.publicKeyJwk,
  };
}

async function deriveSharedAesKey(
  myPrivateKey: CryptoKey,
  peerPublicKeyString: string,
  convId: string,
): Promise<CryptoKey> {
  const peerJwk = JSON.parse(peerPublicKeyString) as JsonWebKey;
  const peerPublicKey = await crypto.subtle.importKey(
    'jwk',
    peerJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );

  const sharedBits = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: peerPublicKey },
    myPrivateKey,
    256,
  );

  const hkdfKey = await crypto.subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey']);
  const enc = new TextEncoder();

  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: enc.encode(`MEET-YOU-CONV:${convId}`),
      info: enc.encode('MEET-YOU-E2EE-AES256-GCM-v1'),
    },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(str: string): Uint8Array {
  const binary = atob(str);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function encryptE2EEText(
  plaintext: string,
  myPrivateKey: CryptoKey,
  peerPublicKeyString: string,
  convId: string,
): Promise<{ ciphertext: string; iv: string }> {
  if (!isWebCryptoAvailable()) {
    throw new Error('WebCrypto unavailable');
  }
  const aesKey = await deriveSharedAesKey(myPrivateKey, peerPublicKeyString, convId);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const encryptedBuffer = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, encoded);
  return {
    ciphertext: toBase64(new Uint8Array(encryptedBuffer)),
    iv: toBase64(iv),
  };
}

export async function decryptE2EEText(
  ciphertext: string,
  iv: string,
  myPrivateKey: CryptoKey,
  peerPublicKeyString: string,
  convId: string,
): Promise<string> {
  if (!isWebCryptoAvailable()) {
    throw new Error('WebCrypto unavailable');
  }
  const aesKey = await deriveSharedAesKey(myPrivateKey, peerPublicKeyString, convId);
  const ivBytes = fromBase64(iv);
  const cipherBytes = fromBase64(ciphertext);
  const decryptedBuffer = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: ivBytes.buffer as ArrayBuffer },
    aesKey,
    cipherBytes.buffer as ArrayBuffer,
  );
  return new TextDecoder().decode(decryptedBuffer);
}

export async function computeSafetyFingerprint(pubKeyA: string, pubKeyB: string): Promise<string> {
  const sorted = [pubKeyA, pubKeyB].sort().join('|');
  let bytes: Uint8Array;
  if (isWebCryptoAvailable()) {
    const hashBuffer = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sorted));
    bytes = new Uint8Array(hashBuffer);
  } else {
    const hex = fallbackSha256Hex(sorted);
    bytes = new Uint8Array(32);
    for (let i = 0; i < 32; i++) {
      bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16) || 0;
    }
  }
  const blocks: string[] = [];
  for (let i = 0; i < 24; i += 2) {
    const num = ((bytes[i] << 8) | bytes[i + 1]) % 100000;
    blocks.push(String(num).padStart(5, '0'));
  }
  return blocks.join(' ');
}

export async function sha256Hex(input: string): Promise<string> {
  if (!isWebCryptoAvailable()) {
    return fallbackSha256Hex(input);
  }
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function normalizePhone(raw: string): string {
  return raw.replace(/[^\d+]/g, '');
}
