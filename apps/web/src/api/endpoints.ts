import {
  IDEMPOTENCY_HEADER,
  type BookDetail,
  type BookListParams,
  type BookSummary,
  type BuybackRequestInput,
  type BuybackRequestReceipt,
  type CartQuote,
  type CartQuoteRequest,
  type Category,
  type Condition,
  type CheckoutPaymentMethod,
  type CreateOrderRequest,
  type Customer,
  type CustomerLoginRequest,
  type CustomerOrderDetail,
  type CustomerOrderSummary,
  type ListResponse,
  type ShippingSettings,
  type StoreSettings,
  type OrderConfirmation,
  type Paginated,
  type PaymentRedirect,
  type PaymentReturnResult,
  type RegisterRequest,
  type SubscribeResult,
  type UpdateProfileRequest
} from "@sct/shared";
import { request } from "./http.js";

/**
 * Bản đồ endpoint REST — một nơi duy nhất biết URL & kiểu dữ liệu của API.
 * Kiểu dữ liệu lấy từ @sct/shared nên FE và BE luôn đồng bộ lúc biên dịch.
 */

export const catalogApi = {
  listBooks: (params: BookListParams, signal?: AbortSignal) =>
    request<Paginated<BookSummary>>("/books", { query: params, signal }),
  getBook: (id: number, signal?: AbortSignal) => request<BookDetail>(`/books/${id}`, { signal }),
  getRelated: (id: number, limit = 4) =>
    request<ListResponse<BookSummary>>(`/books/${id}/related`, { query: { limit } }),
  listCategories: () => request<ListResponse<Category>>("/categories"),
  listConditions: () => request<ListResponse<Condition>>("/conditions")
};

export const checkoutApi = {
  quote: (body: CartQuoteRequest, signal?: AbortSignal) =>
    request<CartQuote>("/cart/quote", { method: "POST", body, signal }),
  placeOrder: (body: CreateOrderRequest, idempotencyKey: string) =>
    request<OrderConfirmation>("/orders", {
      method: "POST",
      body,
      headers: { [IDEMPOTENCY_HEADER]: idempotencyKey },
      timeoutMs: 30_000
    })
};

export const engagementApi = {
  submitBuyback: (body: BuybackRequestInput) =>
    request<BuybackRequestReceipt>("/buyback-requests", { method: "POST", body }),
  subscribe: (email: string) =>
    request<SubscribeResult>("/newsletter/subscriptions", { method: "POST", body: { email } })
};

export const accountApi = {
  register: (body: RegisterRequest) => request<Customer>("/account/register", { method: "POST", body }),
  login: (body: CustomerLoginRequest) => request<Customer>("/account/login", { method: "POST", body }),
  logout: () => request<void>("/account/logout", { method: "POST" }),
  me: (signal?: AbortSignal) => request<Customer>("/account/me", { signal }),
  updateProfile: (body: UpdateProfileRequest) => request<Customer>("/account/me", { method: "PATCH", body }),
  orders: () => request<ListResponse<CustomerOrderSummary>>("/account/orders"),
  order: (code: string) => request<CustomerOrderDetail>(`/account/orders/${encodeURIComponent(code)}`),
  cancelOrder: (code: string) =>
    request<CustomerOrderDetail>(`/account/orders/${encodeURIComponent(code)}/cancel`, { method: "POST" }),
  payOrder: (code: string) =>
    request<PaymentRedirect>(`/account/orders/${encodeURIComponent(code)}/payment`, { method: "POST" })
};

export const settingsApi = {
  shipping: () => request<ShippingSettings>("/settings/shipping"),
  store: () => request<StoreSettings>("/settings/store")
};

export const paymentApi = {
  methods: () => request<ListResponse<CheckoutPaymentMethod>>("/payments/methods"),
  /** Gửi lại nguyên tham số VNPay gắn trên URL trang kết quả để server kiểm tra chữ ký. */
  verifyVnpayReturn: (params: Record<string, string>) =>
    request<PaymentReturnResult>("/payments/vnpay/return", { query: params })
};
