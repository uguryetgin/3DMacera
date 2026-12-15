// Kısıtlı lisanslı fiyatlar: günün şifreli dosyası tarayıcıda, kullanıcının girdiği parolayla çözülür.
// Biçim scripts/lib/locked.mjs ile aynıdır (AES-256-GCM, anahtar PBKDF2-SHA256 ile türetilir).
// Parola hiçbir yere gönderilmez; yalnızca bu sekmenin oturum belleğinde (sessionStorage) tutulur ve sekme
// kapanınca silinir.

const STORAGE_KEY = "kisitli-parola";

export function savedPassword() {
  try {
    return sessionStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}
export function savePassword(password) {
  try {
    sessionStorage.setItem(STORAGE_KEY, password);
  } catch {
    // oturum belleği kapalıysa parola yalnızca bu sayfa açıkken geçerli olur
  }
}
export function forgetPassword() {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // yok sayılır
  }
}

// Günün şifreli dosyası; yoksa null.
export async function fetchLocked(base, date) {
  try {
    const response = await fetch(`${base}data/locked/${date}.json?t=${Date.now()}`, { cache: "no-store" });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

const bytes = (base64) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

// Parola yanlışsa hata fırlatır.
export async function decrypt(box, password) {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: bytes(box.salt), iterations: box.iterations, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"],
  );
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes(box.iv) }, key, bytes(box.data));
  return JSON.parse(new TextDecoder().decode(plain));
}
