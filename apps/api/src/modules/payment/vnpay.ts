import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Giao thức cổng VNPay (phiên bản 2.1.0) — hàm thuần, không phụ thuộc Express hay DB.
 * Tài liệu: https://sandbox.vnpayment.vn/apis/docs/thanh-toan-pay/pay.html
 *
 * Chữ ký: HMAC-SHA512(secret, chuỗi tham số) với chuỗi tham số = các cặp key=value sắp xếp theo key (a→z),
 * mã hoá URL kiểu form (khoảng trắng → "+"), nối bằng "&" — giống code mẫu chính thức của VNPay.
 */

export interface VnpayConfig {
  tmnCode: string;
  hashSecret: string;
  paymentUrl: string;
  returnUrl: string;
  expireMinutes: number;
}

export type VnpayParams = Record<string, string>;

const encode = (v: string) => encodeURIComponent(v).replace(/%20/g, "+");

export function canonicalQuery(params: VnpayParams): string {
  return Object.keys(params)
    .sort()
    .map((k) => `${encode(k)}=${encode(params[k] ?? "")}`)
    .join("&");
}

export const signVnpay = (params: VnpayParams, secret: string) =>
  createHmac("sha512", secret)
    .update(Buffer.from(canonicalQuery(params), "utf-8"))
    .digest("hex");

/** yyyyMMddHHmmss theo giờ Việt Nam (GMT+7) — VNPay yêu cầu, không phụ thuộc múi giờ của máy chủ. */
export function vnpayDate(d: Date): string {
  const t = new Date(d.getTime() + 7 * 3_600_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${t.getUTCFullYear()}${p(t.getUTCMonth() + 1)}${p(t.getUTCDate())}${p(t.getUTCHours())}${p(t.getUTCMinutes())}${p(t.getUTCSeconds())}`;
}

/** VNPay cần IPv4; Node trả IPv6 (::1, ::ffff:1.2.3.4) khi chạy local. */
export function normalizeIp(ip: string | undefined): string {
  if (!ip || ip === "::1") return "127.0.0.1";
  return ip.startsWith("::ffff:") ? ip.slice(7) : ip;
}

export interface PaymentRequest {
  txnRef: string;
  /** Số tiền VND (VNPay nhận số tiền × 100). */
  amount: number;
  /** Nội dung thanh toán — tiếng Việt không dấu, không ký tự đặc biệt. */
  orderInfo: string;
  ipAddr: string;
  now: Date;
}

export function buildPaymentUrl(config: VnpayConfig, req: PaymentRequest): string {
  const params: VnpayParams = {
    vnp_Version: "2.1.0",
    vnp_Command: "pay",
    vnp_TmnCode: config.tmnCode,
    vnp_Locale: "vn",
    vnp_CurrCode: "VND",
    vnp_TxnRef: req.txnRef,
    vnp_OrderInfo: req.orderInfo,
    vnp_OrderType: "other",
    vnp_Amount: String(Math.round(req.amount * 100)),
    vnp_ReturnUrl: config.returnUrl,
    vnp_IpAddr: req.ipAddr,
    vnp_CreateDate: vnpayDate(req.now),
    vnp_ExpireDate: vnpayDate(new Date(req.now.getTime() + config.expireMinutes * 60_000))
  };
  return `${config.paymentUrl}?${canonicalQuery(params)}&vnp_SecureHash=${signVnpay(params, config.hashSecret)}`;
}

export interface VnpayResult {
  txnRef: string;
  /** Số tiền VND (đã chia 100). */
  amount: number;
  responseCode: string;
  transactionStatus: string;
  transactionNo: string | null;
  bankCode: string | null;
  /** Thanh toán thành công: cả mã phản hồi lẫn trạng thái giao dịch đều "00". */
  success: boolean;
}

/**
 * Kiểm tra chữ ký dữ liệu VNPay gửi về (Return URL / IPN). Trả về null nếu chữ ký sai hoặc thiếu trường —
 * khi đó KHÔNG được tin bất kỳ tham số nào.
 */
export function verifyVnpayResult(query: Record<string, unknown>, secret: string): VnpayResult | null {
  const params: VnpayParams = {};
  for (const [k, v] of Object.entries(query)) {
    if (k.startsWith("vnp_") && k !== "vnp_SecureHash" && k !== "vnp_SecureHashType" && typeof v === "string") {
      params[k] = v;
    }
  }
  const received = typeof query.vnp_SecureHash === "string" ? query.vnp_SecureHash.toLowerCase() : "";
  const expected = signVnpay(params, secret);
  if (received.length !== expected.length || !timingSafeEqual(Buffer.from(received), Buffer.from(expected))) {
    return null;
  }

  const { vnp_TxnRef, vnp_Amount, vnp_ResponseCode, vnp_TransactionStatus } = params;
  const amount = Number(vnp_Amount);
  if (!vnp_TxnRef || !vnp_ResponseCode || !Number.isFinite(amount)) return null;
  // Return URL luôn có vnp_TransactionStatus; nếu thiếu thì chỉ dựa vào mã phản hồi.
  const transactionStatus = vnp_TransactionStatus ?? vnp_ResponseCode;
  return {
    txnRef: vnp_TxnRef,
    amount: amount / 100,
    responseCode: vnp_ResponseCode,
    transactionStatus,
    transactionNo: params.vnp_TransactionNo || null,
    bankCode: params.vnp_BankCode || null,
    success: vnp_ResponseCode === "00" && transactionStatus === "00"
  };
}

/** Thông điệp tiếng Việt cho các mã phản hồi thường gặp (bảng mã vnp_ResponseCode). */
const RESPONSE_MESSAGES: Record<string, string> = {
  "00": "Thanh toán thành công.",
  "07": "Giao dịch bị nghi ngờ gian lận. Vui lòng liên hệ ngân hàng.",
  "09": "Thẻ/tài khoản chưa đăng ký dịch vụ Internet Banking.",
  "10": "Xác thực thông tin thẻ/tài khoản không đúng quá 3 lần.",
  "11": "Đã hết thời gian chờ thanh toán.",
  "12": "Thẻ/tài khoản đang bị khoá.",
  "13": "Mã OTP không đúng.",
  "24": "Bạn đã huỷ giao dịch.",
  "51": "Tài khoản không đủ số dư.",
  "65": "Tài khoản đã vượt hạn mức giao dịch trong ngày.",
  "75": "Ngân hàng thanh toán đang bảo trì.",
  "79": "Nhập sai mật khẩu thanh toán quá số lần quy định."
};

export const vnpayMessage = (code: string) => RESPONSE_MESSAGES[code] ?? `Thanh toán không thành công (mã ${code}).`;
