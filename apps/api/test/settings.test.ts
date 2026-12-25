import {
  DEFAULT_SHIPPING,
  DEFAULT_STORE,
  type CartQuote,
  type OrderConfirmation,
  type UploadedImage
} from "@sct/shared";
import supertest from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { API, createTestApp, validCustomer } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof createTestApp>>;
let admin: ReturnType<typeof supertest.agent>;
beforeAll(async () => {
  ctx = await createTestApp();
  admin = supertest.agent(ctx.app);
  await admin
    .post(`${API}/admin/auth/login`)
    .send({ email: "admin@sachchuyentay.vn", password: "admin12345" })
    .expect(200);
});
afterAll(() => ctx.database.close());

/** Báo giá một cuốn sách #1 (45.000đ). */
const quoteOne = async () =>
  (
    await ctx.http
      .post(`${API}/cart/quote`)
      .send({ items: [{ bookId: 1, quantity: 1 }] })
      .expect(200)
  ).body.totals as CartQuote["totals"];

describe("Cài đặt phí giao hàng", () => {
  it("chưa chỉnh → dùng mặc định", async () => {
    expect((await ctx.http.get(`${API}/settings/shipping`).expect(200)).body).toEqual(DEFAULT_SHIPPING);
    expect((await quoteOne()).shippingFee).toBe(DEFAULT_SHIPPING.shippingFee);
  });

  it("chỉ quản trị được đổi; dữ liệu sai bị từ chối với lỗi theo từng trường", async () => {
    await ctx.http
      .put(`${API}/admin/settings/shipping`)
      .send({ shippingFee: 1, freeShippingThreshold: null })
      .expect(401);
    const bad = await admin
      .put(`${API}/admin/settings/shipping`)
      .send({ shippingFee: -5, freeShippingThreshold: 12.5 })
      .expect(400);
    expect(bad.body.errors.map((e: { path: string }) => e.path).sort()).toEqual([
      "body.freeShippingThreshold",
      "body.shippingFee"
    ]);
  });

  it("phí mới áp dụng cho báo giá và đơn mới; đơn cũ giữ nguyên phí đã chốt", async () => {
    const place = async (bookId: number) =>
      (
        await ctx.shopper
          .post(`${API}/orders`)
          .send({ customer: validCustomer, paymentMethod: "cod", items: [{ bookId, quantity: 1 }] })
          .expect(201)
      ).body as OrderConfirmation;
    const before = await place(2);
    expect(before.totals.shippingFee).toBe(DEFAULT_SHIPPING.shippingFee);

    const saved = await admin
      .put(`${API}/admin/settings/shipping`)
      .send({ shippingFee: 18_000, freeShippingThreshold: null })
      .expect(200);
    expect(saved.body).toEqual({ shippingFee: 18_000, freeShippingThreshold: null });
    expect((await ctx.http.get(`${API}/settings/shipping`)).body).toEqual(saved.body);
    expect((await admin.get(`${API}/admin/settings/shipping`)).body).toEqual(saved.body);

    expect(await quoteOne()).toMatchObject({
      shippingFee: 18_000,
      freeShippingThreshold: null,
      freeShippingRemaining: 0
    });
    const after = await place(3);
    expect(after.totals.shippingFee).toBe(18_000);
    expect(after.totals.total).toBe(after.totals.subtotal - after.totals.discount + 18_000);

    const old = (await ctx.shopper.get(`${API}/account/orders/${before.code}`)).body;
    expect(old.totals.shippingFee).toBe(DEFAULT_SHIPPING.shippingFee);

    // Miễn phí cho mọi đơn.
    await admin.put(`${API}/admin/settings/shipping`).send({ shippingFee: 0, freeShippingThreshold: null }).expect(200);
    expect((await quoteOne()).shippingFee).toBe(0);
  });
});

describe("Thông tin cửa hàng (thương hiệu)", () => {
  /** Ảnh WEBP mẫu: chỉ cần đúng "magic bytes". */
  const webp = () => {
    const b = Buffer.alloc(64);
    b.write("RIFF", 0, "ascii");
    b.write("WEBPVP8 ", 8, "ascii");
    return b;
  };
  const uploadLogo = async () =>
    (await admin.post(`${API}/admin/uploads/logo`).set("Content-Type", "image/webp").send(webp()).expect(201))
      .body as UploadedImage;

  it("chưa chỉnh → trả về thương hiệu mặc định", async () => {
    expect((await ctx.http.get(`${API}/settings/store`).expect(200)).body).toEqual(DEFAULT_STORE);
  });

  it("chỉ quản trị được đổi; dữ liệu sai báo lỗi theo từng trường", async () => {
    await ctx.http.put(`${API}/admin/settings/store`).send(DEFAULT_STORE).expect(401);
    const bad = await admin
      .put(`${API}/admin/settings/store`)
      .send({
        ...DEFAULT_STORE,
        name: "A",
        email: "khong-phai-email",
        primaryColor: "red",
        logoUrl: "https://x.vn/a.png"
      })
      .expect(400);
    expect(bad.body.errors.map((e: { path: string }) => e.path).sort()).toEqual([
      "body.email",
      "body.logoUrl",
      "body.name",
      "body.primaryColor"
    ]);
  });

  it("lưu tên, màu, logo; đổi logo thì logo cũ bị xoá khỏi kho", async () => {
    const first = await uploadLogo();
    expect(first.url).toMatch(/^\/images\/brand\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.webp$/);
    await ctx.http.get(first.url).expect(200); // logo xem công khai được

    const saved = await admin
      .put(`${API}/admin/settings/store`)
      .send({ ...DEFAULT_STORE, name: "  Nhà Sách Gió  ", primaryColor: "#1A4D8F", logoUrl: first.url })
      .expect(200);
    expect(saved.body).toMatchObject({ name: "Nhà Sách Gió", primaryColor: "#1a4d8f", logoUrl: first.url });
    expect((await ctx.http.get(`${API}/settings/store`)).body).toEqual(saved.body);

    const second = await uploadLogo();
    await admin
      .put(`${API}/admin/settings/store`)
      .send({ ...saved.body, logoUrl: second.url })
      .expect(200);
    await ctx.http.get(first.url).expect(404);
    await ctx.http.get(second.url).expect(200);
  });
});
