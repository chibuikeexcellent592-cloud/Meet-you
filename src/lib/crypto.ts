// Genuine End-to-End Encryption using standard Web Crypto API (ECDH P-256 + HKDF-SHA256 + AES-GCM 256)

const DB_NAME = 'meetyou-e2ee-keystore';
const STORE_NAME = 'keys';

function openKeyStore(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openKeyStore();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(key);
    req.onsuccess = () => resolve((req.result as T) ?? null);
    req.onerror = () => reject(req.error);
  });
}

async function idbSet(key: string, value: unknown): Promise<void> {
  const db = await openKeyStore();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(value, key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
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
  const hashBuffer = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sorted));
  const bytes = new Uint8Array(hashBuffer);
  // 12 groups of 5-digit blocks (60 digits total)
  const blocks: string[] = [];
  for (let i = 0; i < 24; i += 2) {
    const num = ((bytes[i] << 8) | bytes[i + 1]) % 100000;
    blocks.push(String(num).padStart(5, '0'));
  }
  return blocks.join(' ');
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function normalizePhone(raw: string): string {
  return raw.replace(/[^\d+]/g, '');
}
