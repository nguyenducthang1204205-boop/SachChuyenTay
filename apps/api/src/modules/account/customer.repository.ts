import { and, eq, gt, lte } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { customerSessions, customers, type CustomerRow } from "../../db/schema.js";
import { isConstraintViolation } from "../../db/sql.js";

export interface NewCustomer {
  email: string;
  name: string;
  phone: string;
  passwordHash: string;
}

/** Email đã có tài khoản (ràng buộc UNIQUE — kể cả khi hai người đăng ký cùng lúc). */
export class EmailTakenError extends Error {
  constructor() {
    super("Email đã được đăng ký");
  }
}

export interface CustomerRepository {
  findByEmail(email: string): Promise<CustomerRow | null>;
  /** Ném `EmailTakenError` nếu email đã tồn tại. */
  create(input: NewCustomer): Promise<CustomerRow>;
  updateProfile(id: number, input: { name: string; phone: string; address: string | null }): Promise<CustomerRow>;
  touchLogin(id: number): Promise<void>;
  createSession(input: { id: string; customerId: number; expiresAt: Date; userAgent: string | null }): Promise<void>;
  /** Khách của phiên nếu phiên còn hạn và tài khoản còn hoạt động. */
  findBySession(sessionId: string, now: Date): Promise<CustomerRow | null>;
  deleteSession(sessionId: string): Promise<void>;
  deleteExpiredSessions(now: Date): Promise<void>;
}

export class DrizzleCustomerRepository implements CustomerRepository {
  constructor(private readonly db: Database) {}

  async findByEmail(email: string) {
    const [row] = await this.db.select().from(customers).where(eq(customers.email, email)).limit(1);
    return row ?? null;
  }

  async create(input: NewCustomer) {
    try {
      const [row] = await this.db.insert(customers).values(input).returning();
      if (!row) throw new Error("Không tạo được tài khoản");
      return row;
    } catch (err) {
      if (isConstraintViolation(err, /UNIQUE constraint failed: customers\.email/)) throw new EmailTakenError();
      throw err;
    }
  }

  async updateProfile(id: number, input: { name: string; phone: string; address: string | null }) {
    const [row] = await this.db.update(customers).set(input).where(eq(customers.id, id)).returning();
    if (!row) throw new Error("Không tìm thấy tài khoản");
    return row;
  }

  async touchLogin(id: number) {
    await this.db.update(customers).set({ lastLoginAt: new Date() }).where(eq(customers.id, id));
  }

  async createSession(input: { id: string; customerId: number; expiresAt: Date; userAgent: string | null }) {
    await this.db.insert(customerSessions).values(input);
  }

  async findBySession(sessionId: string, now: Date) {
    const [row] = await this.db
      .select({ customer: customers })
      .from(customerSessions)
      .innerJoin(customers, eq(customerSessions.customerId, customers.id))
      .where(and(eq(customerSessions.id, sessionId), gt(customerSessions.expiresAt, now), eq(customers.isActive, true)))
      .limit(1);
    return row?.customer ?? null;
  }

  async deleteSession(sessionId: string) {
    await this.db.delete(customerSessions).where(eq(customerSessions.id, sessionId));
  }

  async deleteExpiredSessions(now: Date) {
    await this.db.delete(customerSessions).where(lte(customerSessions.expiresAt, now));
  }
}
