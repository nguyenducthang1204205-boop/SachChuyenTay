import type { PaymentReturnResult } from "@sct/shared";
import { paymentApi } from "../api/endpoints.js";
import { ApiError } from "../api/http.js";
import { initAppShell } from "../layout/app-shell.js";
import { byId } from "../lib/dom.js";
import { formatVnd } from "../lib/format.js";
import { html, mount } from "../lib/html.js";
import { icon } from "../ui/icons.js";

/**
 * Trang VNPay chuyển trình duyệt về sau khi thanh toán (VNPAY_RETURN_URL).
 * Không tin tham số trên URL: gửi nguyên chúng lên server để kiểm tra chữ ký và ghi nhận kết quả.
 */

initAppShell();

const root = byId("result-root");

function view(r: PaymentReturnResult) {
  const orderLink = r.orderCode ? `account.html?order=${encodeURIComponent(r.orderCode)}` : "account.html";
  if (r.valid && r.success) {
    return html`<div class="pay-result__icon is-ok">${icon("check")}</div>
      <h1>Thanh toán thành công!</h1>
      <p>Cảm ơn bạn. Đơn hàng đã được thanh toán${r.amount ? html` <strong>${formatVnd(r.amount)}</strong>` : null} và đang chờ chúng tôi đóng gói.</p>
      ${r.orderCode ? html`<span class="order-code">Mã đơn: ${r.orderCode}</span>` : null}
      <div class="pay-result__actions">
        <a class="btn" href="${orderLink}">Xem đơn hàng ${icon("arrow")}</a>
        <a class="btn btn--ghost" href="shop.html">Tiếp tục khám phá</a>
      </div>`;
  }
  return html`<div class="pay-result__icon is-fail">${icon("alert")}</div>
    <h1>${r.valid ? "Thanh toán chưa thành công" : "Không xác nhận được thanh toán"}</h1>
    <p>${r.message}</p>
    ${r.orderCode ? html`<span class="order-code">Mã đơn: ${r.orderCode}</span>` : null}
    <p class="muted" style="margin-top:12px">${
      r.valid
        ? "Đơn hàng vẫn được giữ — bạn có thể thanh toán lại trong mục Đơn hàng của tôi."
        : "Nếu tài khoản của bạn đã bị trừ tiền, hãy liên hệ hotline để được hỗ trợ."
    }</p>
    <div class="pay-result__actions">
      <a class="btn" href="${orderLink}">${r.valid ? "Thanh toán lại" : "Đơn hàng của tôi"} ${icon("arrow")}</a>
      <a class="btn btn--ghost" href="index.html">Về trang chủ</a>
    </div>`;
}

async function init() {
  const params = Object.fromEntries(new URLSearchParams(location.search));
  if (!params.vnp_SecureHash) {
    mount(
      root,
      view({
        valid: false,
        success: false,
        orderCode: null,
        paymentStatus: null,
        amount: null,
        message: "Không có thông tin giao dịch trên trang này."
      })
    );
    return;
  }
  try {
    mount(root, view(await paymentApi.verifyVnpayReturn(params)));
  } catch (err) {
    mount(
      root,
      html`<div class="pay-result__icon is-fail">${icon("alert")}</div>
        <h1>Chưa kiểm tra được kết quả</h1>
        <p>${err instanceof ApiError ? err.message : "Đã có lỗi không mong muốn."}</p>
        <div class="pay-result__actions"><button class="btn" type="button" data-retry>Thử lại</button>
          <a class="btn btn--ghost" href="account.html">Đơn hàng của tôi</a></div>`
    );
    root.querySelector("[data-retry]")?.addEventListener("click", () => void init());
  }
}

void init();
