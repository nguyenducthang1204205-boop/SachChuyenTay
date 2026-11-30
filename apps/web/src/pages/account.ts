import {
  givenName,
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  updateProfileSchema,
  type Customer,
  type CustomerOrderDetail,
  type CustomerOrderSummary,
  type OrderStatus,
  type PaymentStatus
} from "@sct/shared";
import { accountApi } from "../api/endpoints.js";
import { ApiError } from "../api/http.js";
import { initAppShell } from "../layout/app-shell.js";
import { byId, param } from "../lib/dom.js";
import { formatVnd } from "../lib/format.js";
import { html, mount, type SafeHtml } from "../lib/html.js";
import { currentCustomer, loginUrl, setCurrentCustomer } from "../services/session.js";
import { bankTransferPanel, enableCopyButtons } from "../ui/bank-transfer.js";
import { emptyState, errorState } from "../ui/feedback.js";
import {
  applyServerErrors,
  formValues,
  liveValidation,
  textField,
  validateForm,
  type FieldRules
} from "../ui/forms.js";
import { icon } from "../ui/icons.js";
import { toast } from "../ui/toast.js";

initAppShell();

const root = byId("account-root");
const PROFILE_RULES: FieldRules = updateProfileSchema.shape;
const highlight = param("order");

let customer: Customer;
let orders: CustomerOrderSummary[] = [];
const details = new Map<string, CustomerOrderDetail>();

/* ---------- Nhãn trạng thái ---------- */

const STATUS_TONE: Record<OrderStatus, string> = {
  pending: "gold",
  confirmed: "blue",
  shipping: "blue",
  completed: "green",
  cancelled: "muted"
};
const PAY_TONE: Record<PaymentStatus, string> = { unpaid: "muted", paid: "green", failed: "red" };

const pill = (label: string, tone: string) => html`<span class="status-pill status-pill--${tone}">${label}</span>`;

function paymentPill(o: CustomerOrderSummary): SafeHtml {
  // Đơn COD chưa giao: "chưa thanh toán" là bình thường — ghi rõ để khách không lo.
  if (o.paymentMethod === "cod" && o.paymentStatus === "unpaid") {
    return pill(o.status === "cancelled" ? "Không thu tiền" : "Trả khi nhận sách", "muted");
  }
  if (o.status === "cancelled" && o.paymentStatus !== "paid") return pill("Không thu tiền", "muted");
  return pill(PAYMENT_STATUS_LABELS[o.paymentStatus], PAY_TONE[o.paymentStatus]);
}

const formatDate = (iso: string) => new Date(iso).toLocaleString("vi-VN", { dateStyle: "medium", timeStyle: "short" });

/* ---------- Render ---------- */

function orderDetail(d: CustomerOrderDetail): SafeHtml {
  return html`<div class="order-card__detail">
    ${d.bankTransfer ? bankTransferPanel(d.bankTransfer) : null}
    <dl class="order-dl">
      <dt>Người nhận</dt><dd>${d.customerName} · ${d.phone}</dd>
      <dt>Địa chỉ</dt><dd>${d.address}</dd>
      ${d.note ? html`<dt>Ghi chú</dt><dd>${d.note}</dd>` : null}
      ${d.paidAt ? html`<dt>Thanh toán lúc</dt><dd>${formatDate(d.paidAt)}</dd>` : null}
    </dl>
    <div class="order-lines">
      ${d.items.map(
        (i) =>
          html`<div><span><a href="product.html?id=${i.bookId}">${i.title}</a> <span class="muted">× ${i.quantity}</span></span><span>${formatVnd(i.lineTotal)}</span></div>`
      )}
      <div><span>Tạm tính</span><span>${formatVnd(d.totals.subtotal)}</span></div>
      ${d.totals.discount ? html`<div><span>Giảm giá${d.coupon ? ` (${d.coupon.code})` : ""}</span><span>−${formatVnd(d.totals.discount)}</span></div>` : null}
      <div><span>Phí giao hàng</span><span>${d.totals.shippingFee ? formatVnd(d.totals.shippingFee) : "Miễn phí"}</span></div>
      <div class="total"><span>Tổng cộng</span><span>${formatVnd(d.totals.total)}</span></div>
    </div>
  </div>`;
}

function orderCard(o: CustomerOrderSummary): SafeHtml {
  const detail = details.get(o.code);
  const needsPayment = o.canPay;
  const notice = needsPayment
    ? o.paymentStatus === "failed"
      ? "Lần thanh toán trước chưa thành công. Bạn có thể thanh toán lại."
      : "Đơn đang chờ thanh toán qua VNPay."
    : o.awaitingTransfer
      ? "Đơn đang chờ chuyển khoản. Quét mã QR để thanh toán — sách được giữ cho bạn."
      : null;
  return html`<article class="order-card${o.code === highlight ? " is-highlight" : ""}" id="order-${o.code}">
    <header class="order-card__head">
      <div><strong class="order-card__code">${o.code}</strong><span class="muted">${formatDate(o.createdAt)}</span></div>
      <div class="order-card__pills">${pill(ORDER_STATUS_LABELS[o.status], STATUS_TONE[o.status])}${paymentPill(o)}</div>
    </header>
    <div class="order-card__meta">
      <span>${o.itemCount} cuốn · ${PAYMENT_METHOD_LABELS[o.paymentMethod]}</span>
      <strong>${formatVnd(o.total)}</strong>
    </div>
    ${notice ? html`<p class="order-card__notice">${icon("alert")} ${notice}</p>` : null}
    <div class="order-card__actions">
      ${needsPayment ? html`<button class="btn btn--accent btn--sm" type="button" data-pay="${o.code}">${icon("wallet")} Thanh toán ngay</button>` : null}
      ${o.awaitingTransfer && !detail ? html`<button class="btn btn--accent btn--sm" type="button" data-toggle="${o.code}">${icon("qr")} Xem mã QR chuyển khoản</button>` : null}
      ${o.canCancel ? html`<button class="btn btn--ghost btn--sm" type="button" data-cancel="${o.code}">Huỷ đơn</button>` : null}
      <button class="link-btn" type="button" data-toggle="${o.code}" aria-expanded="${!!detail}" aria-controls="detail-${o.code}">
        ${detail ? "Ẩn chi tiết" : "Xem chi tiết"} ${icon("chevronDown")}
      </button>
    </div>
    <div id="detail-${o.code}">${detail ? orderDetail(detail) : null}</div>
  </article>`;
}

function ordersSection(): SafeHtml {
  return html`<section class="panel" aria-labelledby="orders-title">
    <h2 class="panel__title" id="orders-title">Đơn hàng của tôi</h2>
    ${
      orders.length
        ? html`<div class="order-list">${orders.map(orderCard)}</div>`
        : emptyState({
            icon: "package",
            title: "Bạn chưa có đơn hàng nào",
            message: "Những cuốn sách đang chờ được chuyền tay tới bạn.",
            action: html`<a class="btn" href="shop.html">Khám phá cửa hàng ${icon("arrow")}</a>`,
            style: "padding:48px 16px"
          })
    }
  </section>`;
}

function profileSection(): SafeHtml {
  return html`<aside class="panel account-profile" aria-labelledby="profile-title">
    <h2 class="panel__title" id="profile-title">Thông tin của tôi</h2>
    <form id="profile-form" novalidate>
      <div class="form-grid account-profile__grid">
        ${textField("email", "Email đăng nhập", { value: customer.email, readonly: true, full: true })}
        ${textField("name", "Họ và tên", { value: customer.name, required: true, autocomplete: "name", full: true })}
        ${textField("phone", "Số điện thoại", { value: customer.phone, type: "tel", required: true, autocomplete: "tel", full: true })}
        ${textField("address", "Địa chỉ giao sách mặc định", { value: customer.address, autocomplete: "street-address", full: true, hint: "Tự điền sẵn khi bạn đặt hàng." })}
      </div>
      <button class="btn btn--block" type="submit" style="margin-top:20px">Lưu thông tin</button>
    </form>
    <button class="btn btn--ghost btn--block" type="button" data-logout style="margin-top:12px">${icon("logout")} Đăng xuất</button>
  </aside>`;
}

function render() {
  byId("account-title").textContent = `Xin chào, ${givenName(customer.name)}`;
  mount(root, html`<div class="account-layout">${ordersSection()}${profileSection()}</div>`);
}

function rerenderOrder(code: string) {
  const o = orders.find((x) => x.code === code);
  const el = document.getElementById(`order-${code}`);
  if (o && el) el.outerHTML = orderCard(o).value;
}

/* ---------- Hành động ---------- */

/** 401 giữa chừng (phiên hết hạn) → về trang đăng nhập. */
function handleError(err: unknown) {
  if (err instanceof ApiError && err.status === 401) {
    location.href = loginUrl();
    return;
  }
  toast(err instanceof ApiError ? err.message : "Đã có lỗi không mong muốn. Vui lòng thử lại.", { type: "warn" });
}

async function toggleDetail(code: string) {
  if (details.has(code)) {
    details.delete(code);
    return rerenderOrder(code);
  }
  try {
    details.set(code, await accountApi.order(code));
    rerenderOrder(code);
  } catch (err) {
    handleError(err);
  }
}

async function pay(code: string, button: HTMLButtonElement) {
  button.disabled = true;
  button.textContent = "Đang chuyển sang VNPay…";
  try {
    const { paymentUrl } = await accountApi.payOrder(code);
    location.href = paymentUrl;
  } catch (err) {
    button.disabled = false;
    handleError(err);
    await reloadOrders();
  }
}

async function cancel(code: string, button: HTMLButtonElement) {
  if (!confirm(`Huỷ đơn ${code}? Sách trong đơn sẽ được trả lại kệ cho người khác.`)) return;
  button.disabled = true;
  try {
    const updated = await accountApi.cancelOrder(code);
    details.set(code, updated);
    orders = orders.map((o) => (o.code === code ? updated : o));
    rerenderOrder(code);
    toast(`Đã huỷ đơn ${code}.`);
  } catch (err) {
    button.disabled = false;
    handleError(err);
    await reloadOrders();
  }
}

async function reloadOrders() {
  try {
    orders = (await accountApi.orders()).data;
    render();
  } catch {
    /* giữ danh sách cũ */
  }
}

async function saveProfile(form: HTMLFormElement) {
  if (!validateForm(form, PROFILE_RULES)) return;
  const v = formValues(form);
  try {
    customer = await accountApi.updateProfile({ name: v.name ?? "", phone: v.phone ?? "", address: v.address });
    setCurrentCustomer(customer);
    byId("account-title").textContent = `Xin chào, ${givenName(customer.name)}`;
    toast("Đã lưu thông tin của bạn.");
  } catch (err) {
    if (err instanceof ApiError && applyServerErrors(form, err.problem?.errors)) return;
    handleError(err);
  }
}

async function logout() {
  try {
    await accountApi.logout();
  } finally {
    setCurrentCustomer(null);
    location.href = "index.html";
  }
}

root.addEventListener("click", (e) => {
  const t = e.target as Element;
  const payBtn = t.closest<HTMLButtonElement>("[data-pay]");
  if (payBtn) return void pay(payBtn.dataset.pay ?? "", payBtn);
  const cancelBtn = t.closest<HTMLButtonElement>("[data-cancel]");
  if (cancelBtn) return void cancel(cancelBtn.dataset.cancel ?? "", cancelBtn);
  const toggle = t.closest<HTMLElement>("[data-toggle]");
  if (toggle) return void toggleDetail(toggle.dataset.toggle ?? "");
  if (t.closest("[data-logout]")) void logout();
});
root.addEventListener("submit", (e) => {
  e.preventDefault();
  void saveProfile(e.target as HTMLFormElement);
});
liveValidation(root, PROFILE_RULES);
enableCopyButtons(root);

/* ---------- Khởi động ---------- */

async function init() {
  mount(root, html`<div class="panel" style="padding:48px;text-align:center">Đang tải…</div>`);
  try {
    const me = await currentCustomer();
    if (!me) {
      location.replace(loginUrl());
      return;
    }
    customer = me;
    orders = (await accountApi.orders()).data;
    if (highlight && orders.some((o) => o.code === highlight))
      details.set(highlight, await accountApi.order(highlight));
    render();
    if (highlight) document.getElementById(`order-${highlight}`)?.scrollIntoView({ block: "start" });
    if (param("placed") && highlight) {
      toast(
        details.get(highlight)?.bankTransfer
          ? "Đặt hàng thành công! Quét mã QR để chuyển khoản."
          : `Đặt hàng thành công — mã đơn ${highlight}.`,
        { duration: 6000 }
      );
    }
  } catch (err) {
    mount(root, errorState(err, ""));
    root.querySelector("[data-retry]")?.addEventListener("click", () => void init());
  }
}

void init();
