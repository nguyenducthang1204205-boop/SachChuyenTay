import type { AdminOrderDetail, CustomerOrderDetail, OrderConfirmation } from "@sct/shared";
import supertest from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildVietQrPayload, crc16 } from "../src/modules/payment/vietqr.js";
import { API, createTestApp, TEST_BANK, validCustomer } from "./helpers.js";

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

const stockOf = async (id: number) => (await ctx.http.get(`${API}/books/${id}`)).body.stock as number;

async function placeOrder(paymentMethod: "bank" | "cod", bookId: number): Promise<OrderConfirmation> {
  const res = await ctx.shopper
    .post(`${API}/orders`)
    .send({ customer: validCustomer, paymentMethod, items: [{ bookId, quantity: 1 }] })
    .expect(201);
  return res.body as OrderConfirmation;
}

/** Tìm id đơn trong trang quản trị theo từ khoá. */
async function adminFind(q: string) {
  const res = await admin.get(`${API}/admin/orders`).query({ q }).expect(200);
  return res.body.data as { id: number; code: string }[];
}

/** Tách chuỗi EMVCo thành các trường TLV ở một cấp. */
function parseTlv(payload: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < payload.length;) {
    const id = payload.slice(i, i + 2);
    const len = Number(payload.slice(i + 2, i + 4));
    out[id] = payload.slice(i + 4, i + 4 + len);
    i += 4 + len;
  }
  return out;
}

describe("VietQR", () => {
  it("CRC-16/CCITT-FALSE đúng giá trị kiểm chuẩn", () => {
    expect(crc16("123456789")).toBe("29B1");
  });

  it("chuỗi QR theo chuẩn NAPAS: tài khoản, số tiền, nội dung, CRC hợp lệ", () => {
    const account = { bin: "970436", accountNo: "0011001234567", accountName: "NGUYEN VAN A", bankName: "Vietcombank" };
    const payload = buildVietQrPayload(account, 125_000, "SCT261201ABC234");
    const f = parseTlv(payload);
    expect(f["00"]).toBe("01");
    expect(f["01"]).toBe("12");
    const merchant = parseTlv(f["38"]!);
    expect(merchant["00"]).toBe("A000000727");
    expect(merchant["02"]).toBe("QRIBFTTA");
    expect(parseTlv(merchant["01"]!)).toEqual({ "00": "970436", "01": "0011001234567" });
    expect(f["53"]).toBe("704");
    expect(f["54"]).toBe("125000");
    expect(f["58"]).toBe("VN");
    expect(parseTlv(f["62"]!)["08"]).toBe("SCT261201ABC234");
    expect(f["63"]).toBe(crc16(payload.slice(0, -4)));
  });

  it("nội dung có dấu/ký tự đặc biệt được làm sạch; số tiền phải là số nguyên dương", () => {
    const account = { bin: "970422", accountNo: "123456789", accountName: "A", bankName: "MB" };
    expect(parseTlv(parseTlv(buildVietQrPayload(account, 1000, "Đơn #12 – sách"))["62"]!)["08"]).toBe("Don 12 sach");
    expect(() => buildVietQrPayload(account, 0, "X")).toThrow();
    expect(() => buildVietQrPayload(account, 10.5, "X")).toThrow();
  });
});

describe("Chuyển khoản VietQR", () => {
  it("mở phương thức chuyển khoản khi đã cấu hình tài khoản nhận", async () => {
    expect((await ctx.http.get(`${API}/payments/methods`).expect(200)).body.data).toContain("bank");
  });

  it("đặt đơn chuyển khoản: giữ sách, trả về mã QR đúng số tiền + nội dung = mã đơn", async () => {
    const before = await stockOf(4);
    const order = await placeOrder("bank", 4);
    expect(await stockOf(4)).toBe(before - 1);
    expect(order).toMatchObject({ paymentMethod: "bank", paymentStatus: "unpaid", status: "pending" });
    expect(order.paymentUrl).toBeNull();

    const content = order.code.replace(/-/g, "");
    expect(order.bankTransfer).toMatchObject({
      bankName: TEST_BANK.bankName,
      accountNo: TEST_BANK.accountNo,
      accountName: "NGUYEN VAN CHU",
      amount: order.totals.total,
      content
    });
    const f = parseTlv(order.bankTransfer!.qrPayload);
    expect(f["54"]).toBe(String(order.totals.total));
    expect(parseTlv(f["62"]!)["08"]).toBe(content);

    // Trang tài khoản hiện lại mã QR khi khách quay lại sau.
    const list = (await ctx.shopper.get(`${API}/account/orders`).expect(200)).body.data;
    expect(list.find((o: { code: string }) => o.code === order.code)).toMatchObject({
      awaitingTransfer: true,
      canPay: false,
      canCancel: true
    });
    const detail = (await ctx.shopper.get(`${API}/account/orders/${order.code}`).expect(200))
      .body as CustomerOrderDetail;
    expect(detail.bankTransfer?.qrPayload).toBe(order.bankTransfer!.qrPayload);
  });

  it("quản trị tìm được đơn theo nội dung chuyển khoản và bấm “Đã nhận tiền”", async () => {
    const order = await placeOrder("bank", 5);
    const content = order.code.replace(/-/g, "");
    const [found] = await adminFind(content);
    expect(found?.code).toBe(order.code);

    const detail = (await admin.get(`${API}/admin/orders/${found!.id}`).expect(200)).body as AdminOrderDetail;
    expect(detail).toMatchObject({ transferContent: content, canConfirmPayment: true, paymentStatus: "unpaid" });

    await ctx.http.post(`${API}/admin/orders/${found!.id}/confirm-payment`).expect(401);
    const paid = (await admin.post(`${API}/admin/orders/${found!.id}/confirm-payment`).expect(200))
      .body as AdminOrderDetail;
    expect(paid).toMatchObject({ paymentStatus: "paid", canConfirmPayment: false, status: "pending" });
    expect(paid.paidAt).not.toBeNull();
    // Bấm lại không đổi gì (không ghi đè thời điểm nhận tiền).
    const again = (await admin.post(`${API}/admin/orders/${found!.id}/confirm-payment`).expect(200)).body;
    expect(again.paidAt).toBe(paid.paidAt);

    const mine = (await ctx.shopper.get(`${API}/account/orders/${order.code}`).expect(200)).body as CustomerOrderDetail;
    expect(mine).toMatchObject({
      paymentStatus: "paid",
      awaitingTransfer: false,
      canCancel: false,
      bankTransfer: null
    });
  });

  it("không xác nhận tiền cho đơn COD hay đơn chuyển khoản đã huỷ", async () => {
    const cod = await placeOrder("cod", 6);
    const [codRow] = await adminFind(cod.code);
    const res = await admin.post(`${API}/admin/orders/${codRow!.id}/confirm-payment`).expect(422);
    expect(res.body.code).toBe("ORDER_NOT_PAYABLE");

    const bank = await placeOrder("bank", 7);
    await ctx.shopper.post(`${API}/account/orders/${bank.code}/cancel`).expect(200);
    const [bankRow] = await adminFind(bank.code);
    expect((await admin.get(`${API}/admin/orders/${bankRow!.id}`)).body.canConfirmPayment).toBe(false);
    await admin.post(`${API}/admin/orders/${bankRow!.id}/confirm-payment`).expect(422);
  });

  it("đơn chuyển khoản chưa trả tiền không bị tự huỷ như đơn VNPay bỏ dở", async () => {
    const order = await placeOrder("bank", 8);
    await ctx.container.services.checkout.expireAbandonedPayments(new Date(Date.now() + 24 * 3_600_000));
    expect((await ctx.shopper.get(`${API}/account/orders/${order.code}`)).body.status).toBe("pending");
  });

  it("tắt chuyển khoản → đặt đơn chuyển khoản bị từ chối, không trừ kho", async () => {
    const app = await createTestApp({ BANK_ACCOUNT_NO: "" });
    try {
      expect((await app.http.get(`${API}/payments/methods`)).body.data).toEqual(["cod", "vnpay"]);
      const before = (await app.http.get(`${API}/books/1`)).body.stock;
      const res = await app.shopper
        .post(`${API}/orders`)
        .send({ customer: validCustomer, paymentMethod: "bank", items: [{ bookId: 1, quantity: 1 }] })
        .expect(422);
      expect(res.body.code).toBe("PAYMENT_UNAVAILABLE");
      expect((await app.http.get(`${API}/books/1`)).body.stock).toBe(before);
    } finally {
      await app.database.close();
    }
  });
});
