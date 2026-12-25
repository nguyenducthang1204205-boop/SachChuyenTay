import { describe, expect, it } from "vitest";
import { buildSitemap } from "../src/modules/catalog/catalog.sitemap.js";

describe("buildSitemap", () => {
  it("liệt kê trang tĩnh, thể loại có sách (không lặp) và từng cuốn; thoát ký tự XML", () => {
    const updatedAt = new Date("2026-12-01T10:00:00Z");
    const xml = buildSitemap("https://sach.vn", [
      { id: 7, categoryId: "a&b", updatedAt },
      { id: 8, categoryId: "a&b", updatedAt }
    ]);
    expect(xml).toContain("<loc>https://sach.vn/</loc>");
    expect(xml.match(/shop\.html\?cat=a%26b/g)).toHaveLength(1);
    expect(xml).toContain("<loc>https://sach.vn/product.html?id=7</loc><lastmod>2026-12-01</lastmod>");
    expect(xml).toContain("<loc>https://sach.vn/product.html?id=8</loc>");
  });
});
