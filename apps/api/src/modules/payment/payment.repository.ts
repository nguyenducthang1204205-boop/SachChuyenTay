import { and, eq, ne, sql } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { orders, payments, type OrderRow, type PaymentRow } from "../../db/schema.js";

export interface PaymentResultInfo {
  transactionNo: string | null;
  bankCode: string | null;
  responseCode: string;
}

export interface PaymentRepository {
  createAttempt(input: { orderId: number; provider: string; txnRef: string; amount: number }): Promise<void>;
  findByTxnRef(txnRef: string): Promise<{ payment: PaymentRow; order: OrderRow } | null>;
  /**
   * Ghi nhận thanh toán thành công NGUYÊN TỬ: lần thanh toán → paid và đơn → paid.
   * Chỉ áp dụng khi lần thanh toán còn "pending" — cổng gửi lại kết quả cũng không ghi hai lần.
   * Trả về false nếu lần thanh toán đã được xử lý trước đó.
   */
  markPaid(payment: PaymentRow, info: PaymentResultInfo, at: Date): Promise<boolean>;
  /** Ghi nhận thất bại; đơn chuyển "failed" (nếu chưa được trả bằng lần khác) để khách thử lại. */
  markFailed(payment: PaymentRow, info: PaymentResultInfo, at: Date): Promise<boolean>;
}

export class DrizzlePaymentRepository implements PaymentRepository {
  constructor(private readonly db: Database) {}

  async createAttempt(input: { orderId: number; provider: string; txnRef: string; amount: number }) {
    await this.db.insert(payments).values(input);
  }

  async findByTxnRef(txnRef: string) {
    const [row] = await this.db
      .select({ payment: payments, order: orders })
      .from(payments)
      .innerJoin(orders, eq(payments.orderId, orders.id))
      .where(eq(payments.txnRef, txnRef))
      .limit(1);
    return row ?? null;
  }

  async markPaid(payment: PaymentRow, info: PaymentResultInfo, at: Date) {
    const [updated] = await this.db.batch([
      this.db
        .update(payments)
        .set({ ...info, status: "paid", paidAt: at, updatedAt: at })
        .where(and(eq(payments.id, payment.id), eq(payments.status, "pending")))
        .returning({ id: payments.id }),
      this.db
        .update(orders)
        .set({ paymentStatus: "paid", paidAt: at, updatedAt: at })
        .where(
          and(
            eq(orders.id, payment.orderId),
            ne(orders.paymentStatus, "paid"),
            // Câu lệnh trước chạy trước trong batch: chỉ đánh dấu đơn khi chính lần thanh toán này đã là "paid".
            sql`exists (select 1 from ${payments} where ${payments.id} = ${payment.id} and ${payments.status} = 'paid')`
          )
        )
    ]);
    return updated.length === 1;
  }

  async markFailed(payment: PaymentRow, info: PaymentResultInfo, at: Date) {
    const [updated] = await this.db.batch([
      this.db
        .update(payments)
        .set({ ...info, status: "failed", updatedAt: at })
        .where(and(eq(payments.id, payment.id), eq(payments.status, "pending")))
        .returning({ id: payments.id }),
      this.db
        .update(orders)
        .set({ paymentStatus: "failed", updatedAt: at })
        .where(and(eq(orders.id, payment.orderId), eq(orders.paymentStatus, "unpaid")))
    ]);
    return updated.length === 1;
  }
}
