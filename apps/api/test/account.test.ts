import type { Customer, CustomerOrderDetail, CustomerOrderSummary } from "@sct/shared";
import supertest from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { API, createTestApp, shopperAccount, validCustomer, type Agent } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof createTestApp>>;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.database.close());

const stockOf = async (id: number) => (await ctx.http.get(`${API}/books/${id}`)).body.stock as number;

async function newShopper(email: string): Promise<Agent> {
  const agent = supertest.agent(ctx.app);
  await agent
    .post(`${API}/account/register`)
    .send({ name: "Trần Thị Bình", email, phone: "0912345678", password: "binh-12345678" })
    .expect(201);
  return agent;
}

describe("Đăng ký & đăng nhập", () => {
  it("đăng ký → đăng nhập luôn bằng cookie HttpOnly, không trả mật khẩu", async () => {
    const agent = supertest.agent(ctx.app);
    const res = await agent
      .post(`${API}/account/register`)
      .send({ name: "Lê Văn Cường", email: "  Cuong@Example.com ", phone: "0987 654 321", password: "cuong-1234" })
      .expect(201);
    expect(res.body).toEqual({
      id: expect.any(Number),
      email: "cuong@example.com",
      name: "Lê Văn Cường",
      phone: "0987654321",
      address: null
    });
    const cookie = String(res.headers["set-cookie"]);
    expect(cookie).toMatch(/sct_session=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    expect(JSON.stringify(res.body)).not.toMatch(/password/i);

    const me = await agent.get(`${API}/account/me`).expect(200);
    expect((me.body as Customer).email).toBe("cuong@example.com");
  });

  it("email đã đăng ký → 400, lỗi gắn đúng trường email", async () => {
    const res = await ctx.http
      .post(`${API}/account/register`)
      .send({ ...shopperAccount, email: shopperAccount.email.toUpperCase() })
      .expect(400);
    expect(res.body.errors).toEqual([{ path: "body.email", message: expect.stringContaining("đã có tài khoản") }]);
  });

  it("mật khẩu quá ngắn → 400 với thông điệp tiếng Việt", async () => {
    const res = await ctx.http
      .post(`${API}/account/register`)
      .send({ ...shopperAccount, email: "ngan@example.com", password: "123" })
      .expect(400);
    expect(res.body.errors).toEqual([{ path: "body.password", message: "Mật khẩu cần ít nhất 8 ký tự" }]);
  });

  it("đăng nhập sai → 401 cùng một thông điệp dù email có tồn tại hay không", async () => {
    const wrongPass = await ctx.http
      .post(`${API}/account/login`)
      .send({ email: shopperAccount.email, password: "sai-mat-khau" })
      .expect(401);
    const noUser = await ctx.http
      .post(`${API}/account/login`)
      .send({ email: "khongco@example.com", password: "sai-mat-khau" })
      .expect(401);
    expect(wrongPass.body.detail).toBe(noUser.body.detail);
  });

  it("đăng nhập đúng, cập nhật hồ sơ, đăng xuất thì phiên hết hiệu lực", async () => {
    const agent = supertest.agent(ctx.app);
    await agent
      .post(`${API}/account/login`)
      .send({ email: shopperAccount.email, password: shopperAccount.password })
      .expect(200);
    const updated = await agent
      .patch(`${API}/account/me`)
      .send({ name: "Nguyễn Văn An", phone: "0909123456", address: "12 Lê Lợi, Quận 1, TP.HCM" })
      .expect(200);
    expect((updated.body as Customer).address).toBe("12 Lê Lợi, Quận 1, TP.HCM");

    await agent.post(`${API}/account/logout`).expect(204);
    await agent.get(`${API}/account/me`).expect(401);
  });

  it("cookie phiên quản trị không dùng được cho tài khoản khách", async () => {
    const admin = supertest.agent(ctx.app);
    await admin
      .post(`${API}/admin/auth/login`)
      .send({ email: "admin@sachchuyentay.vn", password: "admin12345" })
      .expect(200);
    await admin.get(`${API}/account/me`).expect(401);
  });
});

describe("Đơn hàng của tôi", () => {
  const cod = (bookId: number) => ({ customer: validCustomer, paymentMethod: "cod", items: [{ bookId, quantity: 1 }] });

  it("chưa đăng nhập thì không đặt được hàng (401)", async () => {
    const res = await ctx.http.post(`${API}/orders`).send(cod(1)).expect(401);
    expect(res.body.code).toBe("UNAUTHORIZED");
  });

  it("đơn gắn với tài khoản; người khác không xem được", async () => {
    const placed = await ctx.shopper.post(`${API}/orders`).send(cod(1)).expect(201);
    const list = await ctx.shopper.get(`${API}/account/orders`).expect(200);
    const mine = (list.body.data as CustomerOrderSummary[]).find((o) => o.code === placed.body.code);
    expect(mine).toMatchObject({ status: "pending", paymentStatus: "unpaid", canCancel: true, canPay: false });

    const detail = await ctx.shopper.get(`${API}/account/orders/${placed.body.code}`).expect(200);
    expect((detail.body as CustomerOrderDetail).items).toHaveLength(1);

    const stranger = await newShopper("nguoila@example.com");
    await stranger.get(`${API}/account/orders/${placed.body.code}`).expect(404);
    expect((await stranger.get(`${API}/account/orders`).expect(200)).body.data).toEqual([]);
    await ctx.http.get(`${API}/account/orders`).expect(401);
  });

  it("khách tự huỷ đơn chờ xác nhận → hoàn kho; huỷ lần hai bị từ chối", async () => {
    const before = await stockOf(7);
    const placed = await ctx.shopper.post(`${API}/orders`).send(cod(7)).expect(201);
    expect(await stockOf(7)).toBe(before - 1);

    const cancelled = await ctx.shopper.post(`${API}/account/orders/${placed.body.code}/cancel`).expect(200);
    expect(cancelled.body).toMatchObject({ status: "cancelled", canCancel: false });
    expect(await stockOf(7)).toBe(before);

    const again = await ctx.shopper.post(`${API}/account/orders/${placed.body.code}/cancel`).expect(422);
    expect(again.body.code).toBe("INVALID_TRANSITION");
    expect(await stockOf(7)).toBe(before);
  });

  it("Idempotency-Key của khách khác không trả về đơn của người kia", async () => {
    const body = cod(10);
    await ctx.shopper.post(`${API}/orders`).set("Idempotency-Key", "key-cua-an-0001").send(body).expect(201);
    const other = await newShopper("khac@example.com");
    await other.post(`${API}/orders`).set("Idempotency-Key", "key-cua-an-0001").send(body).expect(409);
  });
});
