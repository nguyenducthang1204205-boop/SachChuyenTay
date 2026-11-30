import type { CustomerOrderDetail, OrderConfirmation, PaymentReturnResult } from "@sct/shared";
import supertest from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { orders } from "../src/db/schema.js";
import { DrizzleOrderRepository } from "../src/modules/checkout/checkout.repository.js";
import { buildPaymentUrl, canonicalQuery, signVnpay, vnpayDate } from "../src/modules/payment/vnpay.js";
import { API, createTestApp, TEST_VNPAY, validCustomer } from "./helpers.js";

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

async function placeVnpayOrder(bookId = 3): Promise<OrderConfirmation> {
  const res = await ctx.shopper
    .post(`${API}/orders`)
    .send({ customer: validCustomer, paymentMethod: "vnpay", items: [{ bookId, quantity: 1 }] })
    .expect(201);
  return res.body as OrderConfirmation;
}

/** Tham số VNPay gửi kèm trong URL thanh toán. */
const urlParams = (paymentUrl: string) => Object.fromEntries(new URL(paymentUrl).searchParams);

/** Dữ liệu "VNPay gửi về" (IPN / Return URL), ký bằng khoá test như cổng thật sẽ ký. */
function vnpayCallback(
  paymentUrl: string,
  {
    responseCode = "00",
    amount,
    secret = TEST_VNPAY.hashSecret
  }: { responseCode?: string; amount?: string; secret?: string } = {}
) {
  const sent = urlParams(paymentUrl);
  const params: Record<string, string> = {
    vnp_Amount: amount ?? sent.vnp_Amount!,
    vnp_BankCode: "NCB",
    vnp_BankTranNo: "VNP14000001",
    vnp_CardType: "ATM",
    vnp_OrderInfo: sent.vnp_OrderInfo!,
    vnp_PayDate: vnpayDate(new Date()),
    vnp_ResponseCode: responseCode,
    vnp_TmnCode: TEST_VNPAY.tmnCode,
    vnp_TransactionNo: "14000001",
    vnp_TransactionStatus: responseCode === "00" ? "00" : "02",
    vnp_TxnRef: sent.vnp_TxnRef!
  };
  return { ...params, vnp_SecureHashType: "HmacSHA512", vnp_SecureHash: signVnpay(params, secret) };
}

const myOrder = async (code: string) =>
  (await ctx.shopper.get(`${API}/account/orders/${code}`).expect(200)).body as CustomerOrderDetail;

describe("Chữ ký VNPay", () => {
  it("URL thanh toán có đủ tham số bắt buộc và chữ ký HMAC-SHA512 đúng", () => {
    const url = buildPaymentUrl(
      {
        ...TEST_VNPAY,
        paymentUrl: "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html",
        returnUrl: "http://localhost:5173/payment-result.html",
        expireMinutes: 15
      },
      {
        txnRef: "SCT2611281ABC",
        amount: 135_000,
        orderInfo: "Thanh toan don hang SCT 1",
        ipAddr: "127.0.0.1",
        now: new Date("2026-11-28T03:00:00Z")
      }
    );
    const { vnp_SecureHash, ...params } = urlParams(url);
    expect(params).toMatchObject({
      vnp_Version: "2.1.0",
      vnp_Command: "pay",
      vnp_TmnCode: TEST_VNPAY.tmnCode,
      vnp_Amount: "13500000",
      vnp_CurrCode: "VND",
      vnp_TxnRef: "SCT2611281ABC",
      // Giờ Việt Nam (GMT+7), không phụ thuộc múi giờ máy chủ
      vnp_CreateDate: "20261128100000",
      vnp_ExpireDate: "20261128101500"
    });
    expect(vnp_SecureHash).toBe(signVnpay(params, TEST_VNPAY.hashSecret));
    // Khoảng trắng mã hoá thành "+" như code mẫu của VNPay
    expect(canonicalQuery({ b: "a b", a: "x&y" })).toBe("a=x%26y&b=a+b");
  });
});

describe("Thanh toán VNPay", () => {
  it("liệt kê phương thức đang mở", async () => {
    expect((await ctx.http.get(`${API}/payments/methods`).expect(200)).body.data).toEqual(["cod", "bank", "vnpay"]);
  });

  it("đặt đơn VNPay → trả URL thanh toán đúng số tiền; đơn chờ thanh toán", async () => {
    const order = await placeVnpayOrder(3);
    expect(order).toMatchObject({ paymentMethod: "vnpay", paymentStatus: "unpaid" });
    const params = urlParams(order.paymentUrl!);
    expect(params.vnp_Amount).toBe(String(order.totals.total * 100));
    expect(params.vnp_OrderInfo).toBe(`Thanh toan don hang ${order.code.replace(/-/g, " ")}`);
    expect(params.vnp_TxnRef).toMatch(/^SCT\d{6}[A-Z0-9]{8}$/);
    expect(await myOrder(order.code)).toMatchObject({ canPay: true, canCancel: true });
  });

  it("IPN thành công → đơn đã thanh toán; gửi lại IPN không ghi hai lần (02)", async () => {
    const order = await placeVnpayOrder(1);
    const callback = vnpayCallback(order.paymentUrl!);

    const ipn = await ctx.http.get(`${API}/payments/vnpay/ipn`).query(callback).expect(200);
    expect(ipn.body).toEqual({ RspCode: "00", Message: "Confirm Success" });
    const paid = await myOrder(order.code);
    expect(paid).toMatchObject({ paymentStatus: "paid", canPay: false, canCancel: false });
    expect(paid.paidAt).not.toBeNull();

    const again = await ctx.http.get(`${API}/payments/vnpay/ipn`).query(callback).expect(200);
    expect(again.body.RspCode).toBe("02");

    // Trình duyệt quay về sau IPN: trang kết quả vẫn báo thành công
    const ret = await ctx.http.get(`${API}/payments/vnpay/return`).query(callback).expect(200);
    expect(ret.body as PaymentReturnResult).toMatchObject({
      valid: true,
      success: true,
      orderCode: order.code,
      paymentStatus: "paid",
      amount: order.totals.total
    });

    // Đơn đã trả tiền thì không tự huỷ được, cũng không tạo thanh toán mới
    const cancel = await ctx.shopper.post(`${API}/account/orders/${order.code}/cancel`).expect(422);
    expect(cancel.body.detail).toContain("đã thanh toán");
    const pay = await ctx.shopper.post(`${API}/account/orders/${order.code}/payment`).expect(422);
    expect(pay.body.code).toBe("ORDER_NOT_PAYABLE");
  });

  it("Return URL tự ghi nhận kết quả khi IPN không tới (chạy ở localhost)", async () => {
    const order = await placeVnpayOrder(2);
    const ret = await ctx.http.get(`${API}/payments/vnpay/return`).query(vnpayCallback(order.paymentUrl!)).expect(200);
    expect(ret.body).toMatchObject({ valid: true, success: true, paymentStatus: "paid" });
    expect((await myOrder(order.code)).paymentStatus).toBe("paid");
  });

  it("khách huỷ trên VNPay → thất bại, thanh toán lại bằng mã giao dịch mới", async () => {
    const order = await placeVnpayOrder(4);
    const ret = await ctx.http
      .get(`${API}/payments/vnpay/return`)
      .query(vnpayCallback(order.paymentUrl!, { responseCode: "24" }))
      .expect(200);
    expect(ret.body).toMatchObject({
      valid: true,
      success: false,
      paymentStatus: "failed",
      message: "Bạn đã huỷ giao dịch."
    });
    expect(await myOrder(order.code)).toMatchObject({ paymentStatus: "failed", canPay: true });

    const retry = await ctx.shopper.post(`${API}/account/orders/${order.code}/payment`).expect(200);
    const newRef = urlParams(retry.body.paymentUrl).vnp_TxnRef;
    expect(newRef).not.toBe(urlParams(order.paymentUrl!).vnp_TxnRef);

    await ctx.http.get(`${API}/payments/vnpay/ipn`).query(vnpayCallback(retry.body.paymentUrl)).expect(200);
    expect((await myOrder(order.code)).paymentStatus).toBe("paid");
  });

  it("từ chối chữ ký sai (97), sai số tiền (04), mã giao dịch lạ (01) — đơn không đổi", async () => {
    const order = await placeVnpayOrder(9);
    const forged = vnpayCallback(order.paymentUrl!, { secret: "khoa-gia-mao" });
    expect((await ctx.http.get(`${API}/payments/vnpay/ipn`).query(forged)).body.RspCode).toBe("97");
    const ret = await ctx.http.get(`${API}/payments/vnpay/return`).query(forged).expect(200);
    expect(ret.body).toMatchObject({ valid: false, success: false });

    const cheap = vnpayCallback(order.paymentUrl!, { amount: "100" });
    expect((await ctx.http.get(`${API}/payments/vnpay/ipn`).query(cheap)).body.RspCode).toBe("04");

    const unknown = vnpayCallback(order.paymentUrl!.replace(/vnp_TxnRef=[^&]+/, "vnp_TxnRef=SCT000000XXXXXXXX"));
    expect((await ctx.http.get(`${API}/payments/vnpay/ipn`).query(unknown)).body.RspCode).toBe("01");

    expect((await myOrder(order.code)).paymentStatus).toBe("unpaid");
  });

  it("khách huỷ đơn VNPay chưa trả tiền → hoàn kho", async () => {
    const before = await stockOf(13);
    const order = await placeVnpayOrder(13);
    await ctx.shopper.post(`${API}/account/orders/${order.code}/cancel`).expect(200);
    expect(await stockOf(13)).toBe(before);
    const pay = await ctx.shopper.post(`${API}/account/orders/${order.code}/payment`).expect(422);
    expect(pay.body.code).toBe("ORDER_NOT_PAYABLE");
  });

  it("đơn COD giao xong → tự chuyển đã thanh toán", async () => {
    const placed = await ctx.shopper
      .post(`${API}/orders`)
      .send({ customer: validCustomer, paymentMethod: "cod", items: [{ bookId: 19, quantity: 1 }] })
      .expect(201);
    const { body } = await admin.get(`${API}/admin/orders`).query({ q: placed.body.code }).expect(200);
    const id = body.data[0].id as number;
    expect(body.data[0].paymentStatus).toBe("unpaid");
    for (const status of ["confirmed", "shipping", "completed"]) {
      await admin.patch(`${API}/admin/orders/${id}/status`).send({ status }).expect(200);
    }
    const detail = await admin.get(`${API}/admin/orders/${id}`).expect(200);
    expect(detail.body).toMatchObject({ status: "completed", paymentStatus: "paid", customerId: expect.any(Number) });
    expect(detail.body.paidAt).not.toBeNull();
  });
});

describe("Tự huỷ đơn VNPay bỏ dở", () => {
  const minutes = (n: number) => new Date(Date.now() + n * 60_000);
  const expire = (at: Date) => ctx.container.services.checkout.expireAbandonedPayments(at);

  it("chưa quá hạn thì giữ; quá hạn (15 phút VNPay + 15 phút dự phòng) thì huỷ và trả sách về kệ", async () => {
    const before = await stockOf(24);
    const order = await placeVnpayOrder(24);
    expect(await stockOf(24)).toBe(before - 1);

    await expire(minutes(20));
    expect((await myOrder(order.code)).status).toBe("pending");

    expect(await expire(minutes(31))).toBeGreaterThanOrEqual(1);
    expect(await myOrder(order.code)).toMatchObject({ status: "cancelled", canPay: false });
    expect(await stockOf(24)).toBe(before);
  });

  it("thời hạn tính từ lần bấm thanh toán gần nhất, không phải lúc đặt", async () => {
    const order = await placeVnpayOrder(21);
    // Lần đầu thất bại, khách bấm thanh toán lại → đồng hồ tính lại từ lần này
    await ctx.http.get(`${API}/payments/vnpay/return`).query(vnpayCallback(order.paymentUrl!, { responseCode: "24" }));
    await ctx.shopper.post(`${API}/account/orders/${order.code}/payment`).expect(200);
    await expire(minutes(29));
    expect((await myOrder(order.code)).status).toBe("pending");
  });

  it("không đụng tới đơn đã thanh toán, đơn COD và đơn chuyển khoản cũ", async () => {
    const paid = await placeVnpayOrder(16);
    await ctx.http.get(`${API}/payments/vnpay/ipn`).query(vnpayCallback(paid.paymentUrl!)).expect(200);
    const cod = await ctx.shopper
      .post(`${API}/orders`)
      .send({ customer: validCustomer, paymentMethod: "cod", items: [{ bookId: 18, quantity: 1 }] })
      .expect(201);
    // Đơn "bank" đặt trước khi có VNPay (không có lần thanh toán online nào)
    await new DrizzleOrderRepository(ctx.database.db).place(
      {
        code: "SCT-LEGACY-BANK1",
        customerName: "Khách cũ",
        phone: "0900000000",
        email: null,
        address: "Địa chỉ cũ, Quận 3",
        note: null,
        paymentMethod: "bank",
        paymentStatus: "unpaid",
        paidAt: null,
        customerId: null,
        couponCode: null,
        couponLabel: null,
        couponPercent: null,
        subtotal: 32_000,
        discount: 0,
        shippingFee: 0,
        total: 32_000,
        savings: 0,
        idempotencyKey: null
      },
      [{ bookId: 6, title: "Số Đỏ", unitPrice: 32_000, originalPrice: 72_000, quantity: 1, lineTotal: 32_000 }]
    );

    await expire(minutes(24 * 60));
    expect((await myOrder(paid.code)).status).toBe("pending");
    expect((await myOrder(cod.body.code)).status).toBe("pending");
    const legacy = (await ctx.database.db.select().from(orders)).find((o) => o.code === "SCT-LEGACY-BANK1");
    expect(legacy?.status).toBe("pending");
  });
});

describe("Chưa cấu hình VNPay / chuyển khoản", () => {
  it("chỉ mở COD; đặt đơn VNPay → 422 PAYMENT_UNAVAILABLE và không trừ kho", async () => {
    const app = await createTestApp({ VNPAY_TMN_CODE: "", VNPAY_HASH_SECRET: "", BANK_ACCOUNT_NO: "" });
    try {
      expect((await app.http.get(`${API}/payments/methods`)).body.data).toEqual(["cod"]);
      const before = (await app.http.get(`${API}/books/1`)).body.stock;
      const res = await app.shopper
        .post(`${API}/orders`)
        .send({ customer: validCustomer, paymentMethod: "vnpay", items: [{ bookId: 1, quantity: 1 }] })
        .expect(422);
      expect(res.body.code).toBe("PAYMENT_UNAVAILABLE");
      expect((await app.http.get(`${API}/books/1`)).body.stock).toBe(before);
    } finally {
      await app.database.close();
    }
  });
});
