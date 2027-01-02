// Password protection of the PC version (buco-pc-<version>.html) on the public page.
// The page is static, so nobody could check a password: the file is published encrypted
// and the browser decrypts it. scripts/encrypt_pc_gateway.mjs uses this same module, so
// the two sides cannot drift apart.
//
// File: 'BPC1' | salt (16) | iv (12) | AES-256-GCM(gzip(content)), key = PBKDF2-SHA-256.

const MAGIC = [0x42, 0x50, 0x43, 0x31];
const SALT = 16;
const IV = 12;
const ITERATIONS = 600000;

async function deriveKey(password, salt, usage) {
    const raw = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS },
        raw, { name: 'AES-GCM', length: 256 }, false, [usage]);
}

async function pipe(bytes, transform) {
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(transform)).arrayBuffer());
}

export async function encryptFile(bytes, password) {
    const salt = crypto.getRandomValues(new Uint8Array(SALT));
    const iv = crypto.getRandomValues(new Uint8Array(IV));
    const packed = await pipe(bytes, new CompressionStream('gzip'));
    const key = await deriveKey(password, salt, 'encrypt');
    const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, packed));
    const out = new Uint8Array(MAGIC.length + SALT + IV + body.length);
    out.set(MAGIC, 0);
    out.set(salt, MAGIC.length);
    out.set(iv, MAGIC.length + SALT);
    out.set(body, MAGIC.length + SALT + IV);
    return out;
}

// The content, or null when the password is wrong. Throws on anything else.
export async function decryptFile(data, password) {
    if (!MAGIC.every((b, i) => data[i] === b)) throw new Error('not an encrypted PC version');
    const start = MAGIC.length + SALT + IV;
    const key = await deriveKey(password, data.slice(MAGIC.length, MAGIC.length + SALT), 'decrypt');
    let packed;
    try {
        packed = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(MAGIC.length + SALT, start) }, key, data.slice(start));
    } catch (err) {
        if (err.name === 'OperationError') return null;
        throw err;
    }
    return pipe(packed, new DecompressionStream('gzip'));
}
