import type { CheckoutPaymentMethod } from "@sct/shared";
import { paymentApi } from "../api/endpoints.js";

let pending: Promise<CheckoutPaymentMethod[]> | null = null;

/**
 * Phương thức thanh toán server đang mở (chuyển khoản / VNPay chỉ có khi đã cấu hình).
 * Mỗi trang chỉ hỏi một lần — footer và giỏ hàng dùng chung. Lỗi mạng → chỉ COD.
 * `fresh`: hỏi lại server (ví dụ khi đặt hàng báo phương thức vừa bị tắt).
 */
export function availablePaymentMethods(fresh = false): Promise<CheckoutPaymentMethod[]> {
  if (fresh || !pending) {
    pending = paymentApi.methods().then(
      (r) => r.data,
      () => ["cod"]
    );
  }
  return pending;
}
