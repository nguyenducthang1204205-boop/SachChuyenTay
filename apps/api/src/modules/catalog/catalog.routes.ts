import { bookIdParamSchema, bookListQuerySchema, relatedQuerySchema } from "@sct/shared";
import { Router, type Request } from "express";
import { parseInput } from "../../core/http/validation.js";
import type { CatalogService } from "./catalog.service.js";

/** Dữ liệu tham chiếu ít thay đổi → cho phép cache ngắn ở trình duyệt / CDN. */
const CACHE_REFERENCE = "public, max-age=60, stale-while-revalidate=300";

export function catalogRoutes(catalog: CatalogService): Router {
  const router = Router();

  router.get("/books", async (req, res) => {
    const query = parseInput(bookListQuerySchema, req.query, "query");
    res.json(await catalog.listBooks(query));
  });

  router.get("/books/:id", async (req, res) => {
    const { id } = parseInput(bookIdParamSchema, req.params, "params");
    res.json(await catalog.getBook(id));
  });

  router.get("/books/:id/related", async (req, res) => {
    const { id } = parseInput(bookIdParamSchema, req.params, "params");
    const { limit } = parseInput(relatedQuerySchema, req.query, "query");
    res.json(await catalog.getRelated(id, limit));
  });

  router.get("/categories", async (_req, res) => {
    res.set("Cache-Control", CACHE_REFERENCE).json(await catalog.listCategories());
  });

  router.get("/conditions", async (_req, res) => {
    res.set("Cache-Control", CACHE_REFERENCE).json(await catalog.listConditions());
  });

  return router;
}

/** Trang không cần máy tìm kiếm ghé (giỏ, tài khoản, quản trị…). */
const ROBOTS_DISALLOW = ["/admin.html", "/cart.html", "/account.html", "/login.html", "/payment-result.html", "/api/"];

/**
 * GET /sitemap.xml và /robots.txt (gắn ở gốc site, ngoài /api). Địa chỉ site lấy từ SITE_URL; thiếu thì suy ra
 * từ request (đúng khi chạy sau proxy có TRUST_PROXY, hoặc khi dev) — nên ai dùng lại mã nguồn cũng không phải sửa file.
 */
export function sitemapRoutes(catalog: CatalogService, siteUrl: string | undefined): Router {
  const router = Router();
  const baseOf = (req: Request) => siteUrl ?? `${req.protocol}://${req.get("host") ?? "localhost"}`;

  router.get("/robots.txt", (req, res) => {
    const lines = ["User-agent: *", "Allow: /", ...ROBOTS_DISALLOW.map((p) => `Disallow: ${p}`), ""];
    res
      .type("text/plain")
      .set("Cache-Control", "public, max-age=86400")
      .send(`${lines.join("\n")}\nSitemap: ${baseOf(req)}/sitemap.xml\n`);
  });

  router.get("/sitemap.xml", async (req, res) => {
    const base = baseOf(req);
    res
      .type("application/xml")
      .set("Cache-Control", "public, max-age=3600")
      .send(await catalog.sitemap(base));
  });
  return router;
}
