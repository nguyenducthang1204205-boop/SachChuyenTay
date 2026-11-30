import {
  calculateTotals,
  ERROR_CODES,
  type AppliedCoupon,
  type BankTransferInfo,
  type CartLineIssue,
  type CartQuote,
  type CartQuoteLine,
  type CreateOrderCommand,
  type Customer,
  type CustomerOrderDetail,
  type CustomerOrderSummary,
  type OrderConfirmation,
  type OrderStatus,
  type PaymentMethod,
  type PaymentStatus
} from "@sct/shared";
import {
  BusinessRuleError,
  ConflictError,
  NotFoundError,
  OutOfStockError,
  type StockShortage
} from "../../core/errors.js";
import { referenceCode } from "../../core/ids.js";
import type { Logger } from "../../core/logger.js";
import type { OrderRow } from "../../db/schema.js";
import { toBookSummary } from "../catalog/catalog.mapper.js";
import type { BookRecord, CatalogRepository } from "../catalog/catalog.repository.js";
import { awaitingTransfer, type PaymentService } from "../payment/payment.service.js";
import type { SettingsService } from "../settings/settings.service.js";
import {
  DuplicateOrderError,
  StockConflictError,
  type CouponRepository,
  type NewOrderItem,
  type OrderAggregate,
  type OrderListRow,
  type OrderRepository
} from "./checkout.repository.js";

interface CartItem {
  bookId: number;
  quantity: number;
}

export interface CheckoutDeps {
  catalog: CatalogRepository;
  coupons: CouponRepository;
  orders: OrderRepository;
  payments: PaymentService;
  /** Phí giao hàng hiện hành (quản trị chỉnh). */
  settings: SettingsService;
  logger: Logger;
  /**
   * Sau bao lâu (phút, tính từ lần bấm thanh toán gần nhất) thì đơn VNPay chưa trả tiền bị coi là bỏ dở
   * và tự huỷ để trả sách về kệ. Phải dài hơn thời hạn thanh toán gửi sang VNPay.
   */
  abandonedPaymentMinutes: number;
  clock?: () => Date;
}

/** Ai đang đặt hàng: khách đã đăng nhập + IP (cổng thanh toán yêu cầu). */
export interface OrderContext {
  customer: Customer;
  clientIp?: string | undefined;
}

/** Số đơn tối đa hiển thị ở trang tài khoản. */
const CUSTOMER_ORDER_LIMIT = 50;

/** Gộp các dòng trùng sách (client có thể gửi trùng). */
function mergeItems(items: readonly CartItem[]): CartItem[] {
  const map = new Map<number, number>();
  for (const it of items) map.set(it.bookId, (map.get(it.bookId) ?? 0) + it.quantity);
  return [...map].map(([bookId, quantity]) => ({ bookId, quantity }));
}

const INVALID_COUPON_MESSAGE = (code: string) => `Mã “${code}” không hợp lệ hoặc đã hết hạn.`;

/**
 * Use-case thanh toán. Giá & tồn kho LUÔN được tính lại ở server — không tin dữ liệu giá từ client.
 */
export class CheckoutService {
  private readonly now: () => Date;

  constructor(private readonly deps: CheckoutDeps) {
    this.now = deps.clock ?? (() => new Date());
  }

  private async resolveCoupon(coupons: CouponRepository, code: string | undefined): Promise<AppliedCoupon | null> {
    if (!code) return null;
    const row = await coupons.findActive(code, this.now());
    return row ? { code: row.code, label: row.label, percent: row.percent } : null;
  }

  /** Báo giá giỏ hàng: kiểm tra tồn kho, áp mã giảm, tính tổng. Không thay đổi dữ liệu. */
  async quote(input: { items: CartItem[]; couponCode?: string | undefined }): Promise<CartQuote> {
    const items = mergeItems(input.items);
    const [rows, coupon, shipping] = await Promise.all([
      this.deps.catalog.findBooksByIds(items.map((i) => i.bookId)),
      this.resolveCoupon(this.deps.coupons, input.couponCode),
      this.deps.settings.shipping()
    ]);
    const byId = new Map(rows.map((r) => [r.id, r]));

    const lines: CartQuoteLine[] = items.map(({ bookId, quantity }) => {
      const row = byId.get(bookId);
      const available = row?.isPublished ? Math.max(0, row.stock) : 0;
      const finalQty = Math.min(quantity, available);
      let issue: CartLineIssue | null = null;
      if (!row || !row.isPublished) issue = "NOT_FOUND";
      else if (available === 0) issue = "SOLD_OUT";
      else if (finalQty < quantity) issue = "QUANTITY_ADJUSTED";
      return {
        bookId,
        requestedQuantity: quantity,
        quantity: finalQty,
        book: row?.isPublished ? toBookSummary(row) : null,
        lineTotal: row ? row.price * finalQty : 0,
        issue
      };
    });

    const totals = calculateTotals({
      lines: lines
        .filter((l) => l.book && l.quantity > 0)
        .map((l) => ({ unitPrice: l.book!.price, originalPrice: l.book!.originalPrice, quantity: l.quantity })),
      couponPercent: coupon?.percent,
      shipping
    });

    return {
      lines,
      coupon,
      couponError: input.couponCode && !coupon ? INVALID_COUPON_MESSAGE(input.couponCode) : null,
      totals
    };
  }

  /** Kiểm tra tồn kho của từng dòng với dữ liệu sách hiện tại. */
  private findShortages(items: readonly CartItem[], rows: readonly BookRecord[]): StockShortage[] {
    const byId = new Map(rows.map((r) => [r.id, r]));
    return items.flatMap(({ bookId, quantity }) => {
      const book = byId.get(bookId);
      const available = book?.isPublished ? book.stock : 0;
      return !book || available < quantity
        ? [{ bookId, title: book?.title ?? null, requested: quantity, available: Math.max(0, available) }]
        : [];
    });
  }

  /**
   * Đặt hàng:
   *  1. Idempotency — cùng key → trả lại đơn đã tạo (không tạo trùng).
   *  2. Đọc sách, kiểm tra tồn kho & mã giảm giá, tính tiền (chỉ đọc).
   *  3. Ghi NGUYÊN TỬ một batch: trừ kho + tạo đơn + dòng đơn. Ràng buộc CHECK stock >= 0 là chốt chặn cuối:
   *     nếu ai đó mua mất hàng giữa bước 2 và 3, cả batch bị huỷ → báo hết hàng, không có đơn nửa vời.
   */
  async placeOrder(
    command: CreateOrderCommand,
    idempotencyKey: string | undefined,
    ctx: OrderContext
  ): Promise<{ order: OrderConfirmation; created: boolean }> {
    if (idempotencyKey) {
      const existing = await this.deps.orders.findByIdempotencyKey(idempotencyKey);
      if (existing) return { order: await this.confirmation(existing, ctx), created: false };
    }
    this.deps.payments.assertMethodAvailable(command.paymentMethod);

    const items = mergeItems(command.items);
    const ids = items.map((i) => i.bookId);
    const rows = await this.deps.catalog.findBooksByIds(ids);
    const shortages = this.findShortages(items, rows);
    if (shortages.length) throw new OutOfStockError(shortages);

    const coupon = await this.resolveCoupon(this.deps.coupons, command.couponCode);
    if (command.couponCode && !coupon) {
      throw new BusinessRuleError(ERROR_CODES.INVALID_COUPON, INVALID_COUPON_MESSAGE(command.couponCode));
    }

    const byId = new Map(rows.map((r) => [r.id, r]));
    const lines: NewOrderItem[] = items.map(({ bookId, quantity }) => {
      const book = byId.get(bookId)!;
      return {
        bookId,
        title: book.title,
        unitPrice: book.price,
        originalPrice: book.originalPrice,
        quantity,
        lineTotal: book.price * quantity
      };
    });
    const totals = calculateTotals({
      lines: lines.map((l) => ({ unitPrice: l.unitPrice, originalPrice: l.originalPrice, quantity: l.quantity })),
      couponPercent: coupon?.percent,
      // Phí ship chốt vào đơn tại thời điểm đặt — đổi cài đặt sau đó không ảnh hưởng đơn cũ.
      shipping: await this.deps.settings.shipping()
    });

    const { customer } = command;
    try {
      const order = await this.deps.orders.place(
        {
          code: referenceCode("SCT", this.now()),
          customerName: customer.name,
          phone: customer.phone,
          email: customer.email ?? ctx.customer.email,
          address: customer.address,
          note: customer.note ?? null,
          paymentMethod: command.paymentMethod,
          paymentStatus: "unpaid",
          paidAt: null,
          customerId: ctx.customer.id,
          couponCode: coupon?.code ?? null,
          couponLabel: coupon?.label ?? null,
          couponPercent: coupon?.percent ?? null,
          subtotal: totals.subtotal,
          discount: totals.discount,
          shippingFee: totals.shippingFee,
          total: totals.total,
          savings: totals.savings,
          idempotencyKey: idempotencyKey ?? null
        },
        lines
      );
      this.deps.logger.info({ orderCode: order.code, total: order.total, lines: order.items.length }, "Order placed");
      return { order: await this.confirmation(order, ctx), created: true };
    } catch (err) {
      if (err instanceof StockConflictError) {
        // Có người mua trước trong tích tắc → đọc lại tồn kho mới nhất để báo chính xác cuốn nào thiếu.
        const latest = this.findShortages(items, await this.deps.catalog.findBooksByIds(ids));
        throw new OutOfStockError(
          latest.length
            ? latest
            : items.map((i) => ({
                ...i,
                title: byId.get(i.bookId)?.title ?? null,
                requested: i.quantity,
                available: 0
              }))
        );
      }
      // Hai request cùng idempotency key chạy song song: request thua trả về đơn của request thắng.
      if (err instanceof DuplicateOrderError && idempotencyKey) {
        const existing = await this.deps.orders.findByIdempotencyKey(idempotencyKey);
        if (existing) return { order: await this.confirmation(existing, ctx), created: false };
      }
      throw err;
    }
  }

  /**
   * Xác nhận đơn; đơn VNPay chưa trả tiền kèm URL thanh toán mới (gửi lại cùng key cũng có URL để trả tiền),
   * đơn chuyển khoản kèm thông tin + mã VietQR.
   */
  private async confirmation(order: OrderAggregate, ctx: OrderContext): Promise<OrderConfirmation> {
    if (order.customerId !== ctx.customer.id) {
      // Idempotency-Key là chuỗi ngẫu nhiên của client; trùng với đơn của người khác thì không trả đơn đó ra.
      throw new ConflictError("Idempotency-Key đã được dùng cho một đơn khác.");
    }
    return {
      ...toConfirmation(order),
      paymentUrl: isPayable(order) ? await this.deps.payments.createVnpayUrl(order, ctx.clientIp) : null,
      bankTransfer: this.deps.payments.bankTransferFor(order)
    };
  }

  /* ---------- Đơn của khách (trang tài khoản) ---------- */

  async listCustomerOrders(customerId: number): Promise<CustomerOrderSummary[]> {
    const rows = await this.deps.orders.listByCustomer(customerId, CUSTOMER_ORDER_LIMIT);
    return rows.map(toCustomerOrderSummary);
  }

  private async ownOrder(customerId: number, code: string): Promise<OrderAggregate> {
    const order = await this.deps.orders.findByCode(code);
    // Đơn của người khác cũng báo "không tìm thấy" — không để lộ mã đơn nào tồn tại.
    if (!order || order.customerId !== customerId) throw new NotFoundError("Không tìm thấy đơn hàng.");
    return order;
  }

  async getCustomerOrder(customerId: number, code: string): Promise<CustomerOrderDetail> {
    const order = await this.ownOrder(customerId, code);
    return toCustomerOrderDetail(order, this.deps.payments.bankTransferFor(order));
  }

  /** Khách tự huỷ: chỉ khi đơn còn chờ xác nhận và chưa thanh toán; sách được hoàn kho. */
  async cancelCustomerOrder(customerId: number, code: string): Promise<CustomerOrderDetail> {
    const order = await this.ownOrder(customerId, code);
    if (!canCancel(order)) {
      throw new BusinessRuleError(
        ERROR_CODES.INVALID_TRANSITION,
        order.paymentStatus === "paid"
          ? "Đơn đã thanh toán — vui lòng liên hệ cửa hàng để huỷ và hoàn tiền."
          : "Đơn đã được xác nhận nên không thể tự huỷ. Vui lòng liên hệ cửa hàng."
      );
    }
    const changed = await this.deps.orders.transitionStatus(order.id, "pending", "cancelled", {
      restock: true,
      onlyIfUnpaid: true
    });
    if (!changed) throw new ConflictError("Đơn hàng vừa được cập nhật. Hãy tải lại trang và thử lại.");
    this.deps.logger.info({ orderCode: order.code, customerId }, "Order cancelled by customer");
    return this.getCustomerOrder(customerId, code);
  }

  /**
   * Huỷ các đơn VNPay bị bỏ dở (không trả tiền sau thời hạn) và hoàn kho — sách cũ thường chỉ có một bản,
   * không thể để một đơn bỏ dở giữ sách mãi. Chạy định kỳ (cron trên Workers, setInterval trên Node).
   * Mỗi đơn huỷ bằng khoá lạc quan: đơn vừa được trả tiền hoặc vừa bấm thanh toán lại thì bỏ qua.
   */
  async expireAbandonedPayments(now = this.now(), batchSize = 50): Promise<number> {
    const cutoff = new Date(now.getTime() - this.deps.abandonedPaymentMinutes * 60_000);
    const ids = await this.deps.orders.findAbandonedOnlineOrders(cutoff, batchSize);
    let cancelled = 0;
    for (const id of ids) {
      const changed = await this.deps.orders.transitionStatus(id, "pending", "cancelled", {
        restock: true,
        onlyIfUnpaid: true,
        noPaymentSince: cutoff
      });
      if (changed) cancelled++;
    }
    if (cancelled) this.deps.logger.info({ cancelled }, "Abandoned online-payment orders cancelled");
    return cancelled;
  }

  /** Thanh toán lại đơn VNPay (lần trước thất bại / khách đóng trang giữa chừng). */
  async payCustomerOrder(customerId: number, code: string, clientIp: string | undefined): Promise<string> {
    const order = await this.ownOrder(customerId, code);
    return this.deps.payments.createVnpayUrl(order, clientIp);
  }
}

const isPayable = (o: Pick<OrderRow, "paymentMethod" | "status" | "paymentStatus">) =>
  o.paymentMethod === "vnpay" && o.status === "pending" && o.paymentStatus !== "paid";

const canCancel = (o: Pick<OrderRow, "status" | "paymentStatus">) =>
  o.status === "pending" && o.paymentStatus !== "paid";

function toCustomerOrderSummary(o: OrderListRow): CustomerOrderSummary {
  return {
    code: o.code,
    status: o.status as OrderStatus,
    paymentMethod: o.paymentMethod as PaymentMethod,
    paymentStatus: o.paymentStatus as PaymentStatus,
    total: o.total,
    itemCount: o.itemCount,
    createdAt: o.createdAt.toISOString(),
    canCancel: canCancel(o),
    canPay: isPayable(o),
    awaitingTransfer: awaitingTransfer(o)
  };
}

function toCustomerOrderDetail(o: OrderAggregate, bankTransfer: BankTransferInfo | null): CustomerOrderDetail {
  const confirmation = toConfirmation(o);
  return {
    ...toCustomerOrderSummary({ ...o, itemCount: o.items.reduce((s, i) => s + i.quantity, 0) }),
    customerName: o.customerName,
    phone: o.phone,
    address: o.address,
    note: o.note,
    coupon: confirmation.coupon,
    totals: confirmation.totals,
    items: confirmation.items,
    paidAt: o.paidAt?.toISOString() ?? null,
    bankTransfer
  };
}

function toConfirmation(order: OrderAggregate): OrderConfirmation {
  return {
    code: order.code,
    status: order.status as OrderStatus,
    paymentMethod: order.paymentMethod as PaymentMethod,
    paymentStatus: order.paymentStatus as PaymentStatus,
    customerName: order.customerName,
    phone: order.phone,
    items: order.items.map((i) => ({
      bookId: i.bookId,
      title: i.title,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
      lineTotal: i.lineTotal
    })),
    coupon:
      order.couponCode && order.couponPercent != null
        ? { code: order.couponCode, label: order.couponLabel ?? order.couponCode, percent: order.couponPercent }
        : null,
    totals: {
      subtotal: order.subtotal,
      discount: order.discount,
      shippingFee: order.shippingFee,
      total: order.total,
      savings: order.savings
    },
    createdAt: order.createdAt.toISOString()
  };
}
