import { defineConfig } from "vite";

// Yayımlanan sayfa yalnızca kendi adresinden dosya yükleyebilsin: dış betik, yazı tipi,
// izleyici ya da veri bağlantısı tarayıcı tarafından engellenir.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

// Geliştirme sunucusu stilleri sayfaya gömdüğü için kural yalnızca derlemede eklenir.
function cspMeta() {
  return {
    name: "csp-meta",
    apply: "build",
    transformIndexHtml() {
      return [
        {
          tag: "meta",
          attrs: { "http-equiv": "Content-Security-Policy", content: CSP },
          injectTo: "head-prepend",
        },
      ];
    },
  };
}

export default defineConfig({
  base: "./", // site hangi alt klasörde yayımlanırsa yayımlansın çalışsın
  plugins: [cspMeta()],
});
