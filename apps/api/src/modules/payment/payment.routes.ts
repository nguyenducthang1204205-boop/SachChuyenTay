import { Router } from "express";
import type { Logger } from "../../core/logger.js";
import type { PaymentService, VnpayOutcome } from "./payment.service.js";

/** Mã phản hồi IPN theo quy định của VNPay. */
const IPN_RESPONSE: Record<VnpayOutcome["kind"], { RspCode: string; Message: string }> = {
  processed: { RspCode: "00", Message: "Confirm Success" },
  "already-processed": { RspCode: "02", Message: "Order already confirmed" },
  "not-found": { RspCode: "01", Message: "Order not found" },
  "invalid-amount": { RspCode: "04", Message: "Invalid amount" },
  "invalid-signature": { RspCode: "97", Message: "Invalid Checksum" }
};

export function paymentRoutes(payments: PaymentService, logger: Logger): Router {
  const router = Router();

  /** Phương thức thanh toán đang mở (VNPay ẩn khi chưa cấu hình). */
  router.get("/payments/methods", (_req, res) => {
    res.json({ data: payments.availableMethods() });
  });

  /**
   * IPN: VNPay gọi server→server để báo kết quả — đây là nguồn ghi nhận chính trên môi trường thật.
   * Luôn trả 200 + JSON {RspCode, Message}; VNPay tự gọi lại nếu không nhận được "00"/"02".
   */
  router.get("/payments/vnpay/ipn", async (req, res) => {
    try {
      const outcome = await payments.handleVnpayResult(req.query, "ipn");
      res.json(IPN_RESPONSE[outcome.kind]);
    } catch (err) {
      logger.error({ err }, "VNPay IPN failed");
      res.json({ RspCode: "99", Message: "Unknown error" });
    }
  });

  /** Trang payment-result.html gửi lại nguyên query VNPay trả về trình duyệt để server kiểm tra chữ ký. */
  router.get("/payments/vnpay/return", async (req, res) => {
    res.set("Cache-Control", "no-store").json(await payments.handleVnpayReturn(req.query));
  });

  return router;
}
