// Kısıtlı lisanslı fiyatların şifrelenmesi. Bu fiyatlar kaynakta "yalnızca özel ve kurum içi kullanım"
// koşuluyla verilir; sitede ve depoda yalnızca şifreli durur, tarayıcıda parolayla çözülür.
// Biçim: AES-256-GCM; anahtar parola + rastgele tuzla PBKDF2-SHA256 (ITERATIONS kez) türetilir.
// Tarayıcı tarafı src/locked.js'dedir; ikisi aynı biçimi kullanır.
import { createCipheriv, createDecipheriv, pbkdf2Sync, randomBytes } from "node:crypto";

export const ITERATIONS = 310000;
export const PASSWORD_ENV = "KISITLI_FIYAT_SIFRESI";

export const password = () => process.env[PASSWORD_ENV] || null;

export function encrypt(value, secret) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = pbkdf2Sync(secret, salt, ITERATIONS, 32, "sha256");
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final(), cipher.getAuthTag()]);
  return { v: 1, kdf: "PBKDF2-SHA256", iterations: ITERATIONS, salt: salt.toString("base64"), iv: iv.toString("base64"), data: body.toString("base64") };
}

// Parola yanlışsa ya da dosya bozuksa null döner.
export function decrypt(box, secret) {
  try {
    const key = pbkdf2Sync(secret, Buffer.from(box.salt, "base64"), box.iterations, 32, "sha256");
    const body = Buffer.from(box.data, "base64");
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(box.iv, "base64"));
    decipher.setAuthTag(body.subarray(body.length - 16));
    return JSON.parse(Buffer.concat([decipher.update(body.subarray(0, body.length - 16)), decipher.final()]).toString("utf8"));
  } catch {
    return null;
  }
}
