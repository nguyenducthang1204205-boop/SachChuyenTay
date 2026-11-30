import {
  ERROR_CODES,
  PAYMENT_METHODS,
  transferContent,
  type BankTransferInfo,
  type CheckoutPaymentMethod,
  type PaymentReturnResult,
  type PaymentStatus
} from "@sct/shared";
import { BusinessRuleError } from "../../core/errors.js";
import { compactReference } from "../../core/ids.js";
import type { Logger } from "../../core/logger.js";
import type { OrderRow } from "../../db/schema.js";
import type { PaymentRepository } from "./payment.repository.js";
import { buildVietQrPayload, type BankAccountConfig } from "./vietqr.js";
import { buildPaymentUrl, normalizeIp, verifyVnpayResult, vnpayMessage, type VnpayConfig } from "./vnpay.js";

/** Kết quả xử lý dữ liệu cổng gửi về — tầng HTTP ánh xạ sang phản hồi IPN hoặc trang kết quả. */
export type VnpayOutcome =
  | { kind: "invalid-signature" }
  | { kind: "not-found" }
  | { kind: "invalid-amount" }
  | { kind: "already-processed"; orderCode: string; paymentStatus: PaymentStatus; success: boolean; amount: number }
  | {
      kind: "processed";
      orderCode: string;
      paymentStatus: PaymentStatus;
      success: boolean;
      amount: number;
      message: string;
    };

/** Phương thức chỉ mở khi đã cấu hình — thông báo khi khách chọn phải phương thức đang tắt. */
const UNAVAILABLE_MESSAGE: Record<CheckoutPaymentMethod, string> = {
  cod: "Thanh toán khi nhận hàng đang tạm ngưng.",
  bank: "Chuyển khoản đang tạm ngưng. Vui lòng chọn phương thức khác.",
  vnpay: "Thanh toán VNPay đang tạm ngưng. Vui lòng chọn phương thức khác."
};

/** Bỏ dấu tiếng Việt + ký tự đặc biệt cho nội dung thanh toán gửi VNPay. */
const asciiInfo = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^A-Za-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Thanh toán: VNPay (tự động) và chuyển khoản VietQR (quản trị xác nhận khi thấy tiền về).
 *
 * VNPay:
 *  - Mỗi lần khách bấm thanh toán = một bản ghi `payments` với mã giao dịch (vnp_TxnRef) riêng.
 *  - Kết quả CHỈ được tin khi chữ ký HMAC hợp lệ và số tiền khớp với lần thanh toán đã lưu.
 *  - Cả IPN (server→server) lẫn Return URL (trình duyệt) đều ghi nhận kết quả; ghi một lần nhờ điều kiện
 *    "lần thanh toán còn pending", nên nhận trùng hay nhận cả hai đều an toàn. Khi dev ở localhost VNPay
 *    không gọi được IPN, nên Return URL là đường ghi nhận chính.
 */
export class PaymentService {
  private readonly now: () => Date;

  constructor(
    private readonly repo: PaymentRepository,
    private readonly vnpay: VnpayConfig | null,
    private readonly bank: BankAccountConfig | null,
    private readonly logger: Logger,
    clock?: () => Date
  ) {
    this.now = clock ?? (() => new Date());
  }

  get vnpayEnabled() {
    return this.vnpay !== null;
  }

  /** Phương thức khách được chọn lúc này (VNPay và chuyển khoản chỉ có khi đã cấu hình). */
  availableMethods(): CheckoutPaymentMethod[] {
    return PAYMENT_METHODS.filter((m) =>
      m === "vnpay" ? this.vnpayEnabled : m === "bank" ? this.bank !== null : true
    );
  }

  assertMethodAvailable(method: CheckoutPaymentMethod) {
    if (!this.availableMethods().includes(method)) {
      throw new BusinessRuleError(ERROR_CODES.PAYMENT_UNAVAILABLE, UNAVAILABLE_MESSAGE[method]);
    }
  }

  /**
   * Thông tin chuyển khoản + mã VietQR cho đơn chuyển khoản còn chờ tiền. null nếu đơn không cần chuyển khoản nữa
   * (đã trả, đã huỷ/đã xác nhận) hoặc cửa hàng đã tắt chuyển khoản.
   */
  bankTransferFor(order: Pick<OrderRow, "code" | "total" | "paymentMethod" | "status" | "paymentStatus">) {
    if (!this.bank || !awaitingTransfer(order)) return null;
    const content = transferContent(order.code);
    const info: BankTransferInfo = {
      bankName: this.bank.bankName,
      accountNo: this.bank.accountNo,
      accountName: this.bank.accountName,
      amount: order.total,
      content,
      qrPayload: buildVietQrPayload(this.bank, order.total, content)
    };
    return info;
  }

  /** Tạo một lần thanh toán mới cho đơn và trả về URL chuyển hướng sang VNPay. */
  async createVnpayUrl(order: OrderRow, clientIp: string | undefined): Promise<string> {
    if (!this.vnpay) this.assertMethodAvailable("vnpay");
    const config = this.vnpay!;
    if (order.paymentMethod !== "vnpay" || order.status !== "pending" || order.paymentStatus === "paid") {
      throw new BusinessRuleError(ERROR_CODES.ORDER_NOT_PAYABLE, "Đơn hàng này không cần thanh toán online nữa.");
    }
    const now = this.now();
    const txnRef = compactReference("SCT", now);
    await this.repo.createAttempt({ orderId: order.id, provider: "vnpay", txnRef, amount: order.total });
    this.logger.info({ orderCode: order.code, txnRef }, "VNPay payment started");
    return buildPaymentUrl(config, {
      txnRef,
      amount: order.total,
      orderInfo: asciiInfo(`Thanh toan don hang ${order.code}`),
      ipAddr: normalizeIp(clientIp),
      now
    });
  }

  async handleVnpayResult(query: Record<string, unknown>, source: "ipn" | "return"): Promise<VnpayOutcome> {
    if (!this.vnpay) return { kind: "invalid-signature" };
    const result = verifyVnpayResult(query, this.vnpay.hashSecret);
    if (!result) {
      this.logger.warn({ source }, "VNPay result with invalid signature");
      return { kind: "invalid-signature" };
    }

    const found = await this.repo.findByTxnRef(result.txnRef);
    if (!found) return { kind: "not-found" };
    const { payment, order } = found;
    if (payment.amount !== result.amount) {
      this.logger.warn(
        { txnRef: result.txnRef, expected: payment.amount, got: result.amount },
        "VNPay amount mismatch"
      );
      return { kind: "invalid-amount" };
    }

    if (payment.status !== "pending") {
      return {
        kind: "already-processed",
        orderCode: order.code,
        paymentStatus: order.paymentStatus as PaymentStatus,
        success: payment.status === "paid",
        amount: payment.amount
      };
    }

    const info = { transactionNo: result.transactionNo, bankCode: result.bankCode, responseCode: result.responseCode };
    const at = this.now();
    if (result.success) {
      await this.repo.markPaid(payment, info, at);
      if (order.status === "cancelled") {
        // Khách trả tiền cho đơn đã huỷ (ví dụ mở hai tab) → cần hoàn tiền thủ công.
        this.logger.warn({ orderCode: order.code, txnRef: result.txnRef }, "Payment received for cancelled order");
      }
      this.logger.info({ orderCode: order.code, txnRef: result.txnRef, source }, "VNPay payment succeeded");
    } else {
      await this.repo.markFailed(payment, info, at);
      this.logger.info({ orderCode: order.code, code: result.responseCode, source }, "VNPay payment failed");
    }

    const fresh = (await this.repo.findByTxnRef(result.txnRef))?.order ?? order;
    return {
      kind: "processed",
      orderCode: order.code,
      paymentStatus: fresh.paymentStatus as PaymentStatus,
      success: result.success,
      amount: payment.amount,
      message: vnpayMessage(result.responseCode)
    };
  }

  /** Dữ liệu cho trang kết quả thanh toán (trình duyệt quay về từ VNPay). */
  async handleVnpayReturn(query: Record<string, unknown>): Promise<PaymentReturnResult> {
    const outcome = await this.handleVnpayResult(query, "return");
    switch (outcome.kind) {
      case "invalid-signature":
      case "invalid-amount":
        return {
          valid: false,
          success: false,
          orderCode: null,
          paymentStatus: null,
          amount: null,
          message: "Dữ liệu thanh toán không hợp lệ. Nếu tài khoản đã bị trừ tiền, vui lòng liên hệ chúng tôi."
        };
      case "not-found":
        return {
          valid: false,
          success: false,
          orderCode: null,
          paymentStatus: null,
          amount: null,
          message: "Không tìm thấy giao dịch."
        };
      case "already-processed":
        return {
          valid: true,
          success: outcome.success,
          orderCode: outcome.orderCode,
          paymentStatus: outcome.paymentStatus,
          amount: outcome.amount,
          message: outcome.success ? "Thanh toán thành công." : "Giao dịch này không thành công."
        };
      case "processed":
        return {
          valid: true,
          success: outcome.success,
          orderCode: outcome.orderCode,
          paymentStatus: outcome.paymentStatus,
          amount: outcome.amount,
          message: outcome.message
        };
    }
  }
}

/** Đơn chuyển khoản đang chờ tiền về: còn "chờ xác nhận" và chưa thanh toán. */
export const awaitingTransfer = (o: Pick<OrderRow, "paymentMethod" | "status" | "paymentStatus">) =>
  o.paymentMethod === "bank" && o.status === "pending" && o.paymentStatus !== "paid";
