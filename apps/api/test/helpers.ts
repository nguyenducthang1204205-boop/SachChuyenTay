import supertest from "supertest";
import { bootstrap, type Application } from "../src/bootstrap.js";
import { loadConfig } from "../src/config/env.js";

/** Khoá VNPay dùng trong test (không phải khoá thật) — test tự ký dữ liệu "cổng gửi về" bằng khoá này. */
export const TEST_VNPAY = { tmnCode: "TESTTMN1", hashSecret: "TEST_SECRET_KEY_123" } as const;

/** Tài khoản nhận chuyển khoản dùng trong test (BIN Vietcombank, số tài khoản giả). */
export const TEST_BANK = {
  bin: "970436",
  accountNo: "0011001234567",
  accountName: "Nguyễn Văn Chủ",
  bankName: "Vietcombank"
} as const;

export type Agent = ReturnType<typeof supertest.agent>;

export const shopperAccount = {
  name: "Nguyễn Văn An",
  email: "an@example.com",
  phone: "0909123456",
  password: "matkhau-an-123"
};

/**
 * Ứng dụng hoàn chỉnh chạy trên SQLite in-memory (libsql — cùng SQL với Cloudflare D1), đã migrate + seed.
 * `shopper` là một khách đã đăng ký và đăng nhập (giữ cookie phiên) — đặt hàng bắt buộc đăng nhập.
 */
export async function createTestApp(
  overrides: Record<string, string | undefined> = {}
): Promise<Application & { http: ReturnType<typeof supertest>; shopper: Agent }> {
  const config = loadConfig({
    NODE_ENV: "test",
    UPLOADS_DIR: "memory://",
    DATABASE_URL: ":memory:",
    DB_AUTO_MIGRATE: "true",
    DB_SEED_IF_EMPTY: "true",
    VNPAY_TMN_CODE: TEST_VNPAY.tmnCode,
    VNPAY_HASH_SECRET: TEST_VNPAY.hashSecret,
    BANK_BIN: TEST_BANK.bin,
    BANK_ACCOUNT_NO: TEST_BANK.accountNo,
    BANK_ACCOUNT_NAME: TEST_BANK.accountName,
    BANK_NAME: TEST_BANK.bankName,
    ...overrides
  });
  const application = await bootstrap(config);
  const shopper = supertest.agent(application.app);
  await shopper.post(`${API}/account/register`).send(shopperAccount).expect(201);
  return { ...application, http: supertest(application.app), shopper };
}

export const API = "/api/v1";

export const validCustomer = {
  name: "Nguyễn Văn An",
  phone: "0909 123 456",
  email: "an@example.com",
  address: "123 Nguyễn Văn Cừ, Quận 5, TP.HCM"
};
