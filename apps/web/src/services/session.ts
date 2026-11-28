import type { Customer } from "@sct/shared";
import { accountApi } from "../api/endpoints.js";
import { ApiError } from "../api/http.js";

/**
 * Khách đang đăng nhập (phiên nằm trong cookie HttpOnly nên JS không đọc được — phải hỏi server).
 * Kết quả được nhớ trong trang; 401 → null (chưa đăng nhập).
 */
let current: Promise<Customer | null> | null = null;

export function currentCustomer(): Promise<Customer | null> {
  current ??= accountApi.me().catch((err: unknown) => {
    if (err instanceof ApiError && err.status === 401) return null;
    current = null; // lỗi mạng: lần sau hỏi lại
    throw err;
  });
  return current;
}

export function setCurrentCustomer(customer: Customer | null) {
  current = Promise.resolve(customer);
}

/** Chỉ cho phép quay về trang nội bộ (chống open redirect qua tham số ?next=). */
export function safeNext(next: string | null, fallback = "account.html"): string {
  // Chỉ tên trang ("cart", "cart.html?x=1"), không có "//", ":" hay đường dẫn tuyệt đối.
  return next && /^[a-z-]+(\.html)?([?#][^\s:]*)?$/.test(next) && !next.includes("//") ? next : fallback;
}

export const loginUrl = (next = location.pathname.replace(/^\//, "") + location.search) =>
  `login.html?next=${encodeURIComponent(next || "index.html")}`;
