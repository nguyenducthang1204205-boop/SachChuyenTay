import { z } from "zod";
import { MAX_CART_LINES } from "../constants.js";
import type { OrderTotals } from "../domain/pricing.js";
import { cartItemSchema, couponCodeSchema, type AppliedCoupon } from "./cart.js";
import { optionalEmailSchema, optionalText, personNameSchema, phoneSchema } from "./common.js";

/**
 * Phương thức khách được chọn khi đặt hàng (server chỉ mở những phương thức đã cấu hình):
 * cod: trả khi nhận sách · bank: chuyển khoản qua mã VietQR, quản trị xác nhận khi nhận tiền · vnpay: cổng VNPay.
 */
export const PAYMENT_METHODS = ["cod", "bank", "vnpay"] as const;
export type CheckoutPaymentMethod = (typeof PAYMENT_METHODS)[number];
/** Gồm cả phương thức cũ (momo) của các đơn đặt trước đây — chỉ còn để hiển thị. */
export type PaymentMethod = CheckoutPaymentMethod | "momo";

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cod: "COD",
  vnpay: "VNPay",
  bank: "Chuyển khoản",
  momo: "Ví điện tử"
};

/** unpaid: chưa trả · paid: đã nhận tiền · failed: lần thanh toán online gần nhất thất bại (có thể thử lại). */
export const PAYMENT_STATUSES = ["unpaid", "paid", "failed"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  unpaid: "Chưa thanh toán",
  paid: "Đã thanh toán",
  failed: "Thanh toán thất bại"
};

export const ORDER_STATUSES = ["pending", "confirmed", "shipping", "completed", "cancelled"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const customerSchema = z.object({
  name: personNameSchema,
  phone: phoneSchema,
  email: optionalEmailSchema,
  address: z.string("Vui lòng nhập địa chỉ").trim().min(8, "Vui lòng nhập địa chỉ đầy đủ").max(300, "Địa chỉ quá dài"),
  note: optionalText(500)
});
export type CustomerInput = z.input<typeof customerSchema>;

export const createOrderSchema = z.object({
  customer: customerSchema,
  paymentMethod: z.enum(PAYMENT_METHODS, "Phương thức thanh toán không hợp lệ"),
  items: z.array(cartItemSchema).min(1, "Giỏ hàng đang trống").max(MAX_CART_LINES),
  couponCode: couponCodeSchema
});
export type CreateOrderRequest = z.input<typeof createOrderSchema>;
export type CreateOrderCommand = z.output<typeof createOrderSchema>;

export interface OrderLine {
  bookId: number;
  title: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface OrderConfirmation {
  code: string;
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  customerName: string;
  phone: string;
  items: OrderLine[];
  coupon: AppliedCoupon | null;
  totals: Omit<OrderTotals, "freeShippingRemaining" | "freeShippingThreshold">;
  createdAt: string;
  /** Đơn VNPay chưa thanh toán: chuyển trình duyệt tới đây để trả tiền. */
  paymentUrl?: string | null;
  /** Đơn chuyển khoản chưa thanh toán: thông tin để khách quét mã VietQR. */
  bankTransfer?: BankTransferInfo | null;
}

/** Thông tin chuyển khoản cho một đơn: hiển thị kèm mã VietQR (đã điền sẵn số tiền và nội dung). */
export interface BankTransferInfo {
  bankName: string;
  accountNo: string;
  accountName: string;
  amount: number;
  /** Nội dung chuyển khoản = mã đơn bỏ dấu "-" (ngân hàng hay lược bỏ ký tự đặc biệt). */
  content: string;
  /** Chuỗi VietQR (chuẩn EMVCo/NAPAS) để vẽ thành mã QR. */
  qrPayload: string;
}

/** Nội dung chuyển khoản của một đơn — server và giao diện quản trị dùng chung để đối chiếu. */
export const transferContent = (orderCode: string) => orderCode.replace(/-/g, "");

/** Header dùng để chống tạo trùng đơn khi người dùng bấm nhiều lần / mạng chập chờn. */
export const IDEMPOTENCY_HEADER = "Idempotency-Key";

/* ---------- Đơn hàng của khách (trang "Tài khoản của tôi") ---------- */

export interface CustomerOrderSummary {
  code: string;
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  total: number;
  itemCount: number;
  createdAt: string;
  /** Khách còn tự huỷ được (chờ xác nhận và chưa trả tiền). */
  canCancel: boolean;
  /** Đơn VNPay còn chờ thanh toán → hiện nút "Thanh toán ngay". */
  canPay: boolean;
  /** Đơn chuyển khoản còn chờ tiền về → hiện mã QR. */
  awaitingTransfer: boolean;
}

export interface CustomerOrderDetail extends CustomerOrderSummary {
  customerName: string;
  phone: string;
  address: string;
  note: string | null;
  coupon: AppliedCoupon | null;
  totals: Omit<OrderTotals, "freeShippingRemaining" | "freeShippingThreshold">;
  items: OrderLine[];
  paidAt: string | null;
  /** Có khi đơn đang chờ chuyển khoản. */
  bankTransfer: BankTransferInfo | null;
}

export const orderCodeParamSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{6,40}$/, "Mã đơn không hợp lệ")
});

/* ---------- Thanh toán online ---------- */

export interface PaymentRedirect {
  paymentUrl: string;
}

/** Kết quả trang quay về từ cổng thanh toán (đã kiểm tra chữ ký ở server). */
export interface PaymentReturnResult {
  /** Chữ ký hợp lệ hay không — false thì không tin bất kỳ thông tin nào khác. */
  valid: boolean;
  success: boolean;
  orderCode: string | null;
  paymentStatus: PaymentStatus | null;
  amount: number | null;
  message: string;
}
