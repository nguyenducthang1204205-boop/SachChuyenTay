import type { Customer } from "@sct/shared";
import { UnauthorizedError, ValidationError } from "../../core/errors.js";
import type { Logger } from "../../core/logger.js";
import { hashSessionToken, newSessionToken } from "../../core/session-token.js";
import type { CustomerRow } from "../../db/schema.js";
import { getDummyHash, hashPassword, verifyPassword } from "../auth/password.js";
import { EmailTakenError, type CustomerRepository } from "./customer.repository.js";

export const toCustomer = (c: CustomerRow): Customer => ({
  id: c.id,
  email: c.email,
  name: c.name,
  phone: c.phone,
  address: c.address
});

export interface CustomerSession {
  token: string;
  expiresAt: Date;
  customer: Customer;
}

/** Đăng ký / đăng nhập / phiên của khách hàng. Tách hẳn khỏi tài khoản quản trị (bảng & cookie riêng). */
export class AccountService {
  constructor(
    private readonly repo: CustomerRepository,
    private readonly sessionTtlDays: number,
    private readonly logger: Logger
  ) {}

  private async startSession(customer: CustomerRow, userAgent: string | null): Promise<CustomerSession> {
    const token = newSessionToken();
    const expiresAt = new Date(Date.now() + this.sessionTtlDays * 86_400_000);
    await this.repo.createSession({ id: hashSessionToken(token), customerId: customer.id, expiresAt, userAgent });
    // Dọn phiên hết hạn ngay trong request (chờ xong): promise "thả nổi" có thể bị Workers huỷ khi đã trả
    // response, hoặc chạy sau khi DB đã đóng. Lỗi dọn dẹp không được làm hỏng việc đăng nhập.
    await this.repo.deleteExpiredSessions(new Date()).catch(() => undefined);
    return { token, expiresAt, customer: toCustomer(customer) };
  }

  /** Đăng ký rồi đăng nhập luôn. Email đã dùng → lỗi gắn vào trường email. */
  async register(
    input: { name: string; email: string; phone: string; password: string },
    userAgent: string | null
  ): Promise<CustomerSession> {
    let customer: CustomerRow;
    try {
      customer = await this.repo.create({
        email: input.email,
        name: input.name,
        phone: input.phone,
        passwordHash: await hashPassword(input.password)
      });
    } catch (err) {
      if (err instanceof EmailTakenError) {
        throw new ValidationError(
          [{ path: "body.email", message: "Email này đã có tài khoản. Hãy đăng nhập." }],
          "Email này đã có tài khoản."
        );
      }
      throw err;
    }
    this.logger.info({ customerId: customer.id }, "Customer registered");
    return this.startSession(customer, userAgent);
  }

  async login(email: string, password: string, userAgent: string | null): Promise<CustomerSession> {
    const customer = await this.repo.findByEmail(email);
    const ok = await verifyPassword(password, customer?.passwordHash ?? (await getDummyHash()));
    if (!customer || !customer.isActive || !ok) {
      this.logger.warn("Customer login failed");
      throw new UnauthorizedError("Email hoặc mật khẩu không đúng.");
    }
    await this.repo.touchLogin(customer.id);
    return this.startSession(customer, userAgent);
  }

  async authenticate(token: string | undefined): Promise<Customer> {
    if (!token) throw new UnauthorizedError("Vui lòng đăng nhập để tiếp tục.");
    const customer = await this.repo.findBySession(hashSessionToken(token), new Date());
    if (!customer) throw new UnauthorizedError("Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.");
    return toCustomer(customer);
  }

  async logout(token: string | undefined) {
    if (token) await this.repo.deleteSession(hashSessionToken(token));
  }

  async updateProfile(id: number, input: { name: string; phone: string; address?: string | undefined }) {
    return toCustomer(await this.repo.updateProfile(id, { ...input, address: input.address ?? null }));
  }
}
