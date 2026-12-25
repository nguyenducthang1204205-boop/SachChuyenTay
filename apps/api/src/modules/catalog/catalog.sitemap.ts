/**
 * Sitemap XML (sitemaps.org 0.9) cho công cụ tìm kiếm: các trang tĩnh, từng thể loại có sách và từng cuốn đang bán.
 * Hàm thuần — không biết gì về HTTP hay SQL, nên test trực tiếp được.
 * `siteUrl` không có dấu / cuối (env.ts đã bỏ; địa chỉ suy ra từ request cũng không có).
 */

export interface SitemapBook {
  id: number;
  categoryId: string;
  updatedAt: Date;
}

const STATIC_PAGES = ["/", "/shop.html", "/sell.html"] as const;

const escapeXml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

const url = (loc: string, lastmod?: Date) =>
  `  <url><loc>${escapeXml(loc)}</loc>${lastmod ? `<lastmod>${lastmod.toISOString().slice(0, 10)}</lastmod>` : ""}</url>`;

/** `books`: các cuốn đang bán. Thể loại đưa vào sitemap là những thể loại có ít nhất một cuốn trong đó. */
export function buildSitemap(siteUrl: string, books: readonly SitemapBook[]): string {
  const categoryIds = [...new Set(books.map((b) => b.categoryId))];
  const lines = [
    ...STATIC_PAGES.map((p) => url(siteUrl + p)),
    ...categoryIds.map((id) => url(`${siteUrl}/shop.html?cat=${encodeURIComponent(id)}`)),
    ...books.map((b) => url(`${siteUrl}/product.html?id=${b.id}`, b.updatedAt))
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${lines.join("\n")}\n</urlset>\n`;
}
