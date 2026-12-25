import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv } from "vite";

const root = fileURLToPath(new URL(".", import.meta.url));
const PAGES = ["index", "shop", "product", "cart", "sell", "login", "account", "payment-result", "admin"] as const;

/**
 * Địa chỉ công khai của site cho canonical / Open Graph trong HTML (%VITE_SITE_URL%). Thứ tự ưu tiên:
 * biến môi trường VITE_SITE_URL → vars.SITE_URL trong wrangler.jsonc (nguồn chung với API) → localhost.
 */
function siteUrlFromWrangler(): string | undefined {
  try {
    const jsonc = readFileSync(new URL("../../wrangler.jsonc", import.meta.url), "utf8");
    return /"SITE_URL"\s*:\s*"([^"]+)"/.exec(jsonc)?.[1];
  } catch {
    return undefined;
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, root, "");
  const target = env.VITE_DEV_API_PROXY || "http://localhost:4000";
  // Vite thay %VITE_SITE_URL% trong HTML bằng biến môi trường; đặt mặc định để build không bao giờ để lại chỗ trống.
  process.env.VITE_SITE_URL = (env.VITE_SITE_URL || siteUrlFromWrangler() || "http://localhost:5173").replace(
    /\/+$/,
    ""
  );
  // /images: ảnh bìa do API phục vụ (trên Cloudflare/nginx cũng cùng domain với web)
  const proxy = {
    "/api": { target, changeOrigin: true },
    "/images": { target, changeOrigin: true },
    "/sitemap.xml": { target, changeOrigin: true },
    "/robots.txt": { target, changeOrigin: true }
  };

  return {
    root,
    server: { port: 5173, strictPort: true, proxy },
    preview: { port: 4173, proxy },
    build: {
      target: "es2022",
      // File có hash trong tên → /static/*, cache 1 năm (public/_headers). Tách khỏi /assets/ của thư mục public
      // (logo, ảnh chia sẻ) vì những file đó giữ nguyên tên nên không được cache vĩnh viễn.
      assetsDir: "static",
      // Source map chỉ sinh khi cần gỡ lỗi (VITE_SOURCEMAP=1), không đưa lên site thật.
      sourcemap: env.VITE_SOURCEMAP === "1",
      // Multi-page app: mỗi trang HTML là một entry, Vite tự tách chunk dùng chung.
      rollupOptions: {
        input: Object.fromEntries(PAGES.map((p) => [p, `${root}${p}.html`]))
      }
    }
  };
});
