import type { BankTransferInfo } from "@sct/shared";
import qrcode from "qrcode-generator";
import { formatVnd } from "../lib/format.js";
import { html, type SafeHtml } from "../lib/html.js";
import { icon } from "./icons.js";
import { toast } from "./toast.js";

/** Ảnh mã QR (data URL) từ chuỗi VietQR do server tạo — vẽ ngay trên máy, không gửi dữ liệu đơn đi đâu khác. */
function qrImage(payload: string): string {
  const qr = qrcode(0, "M");
  qr.addData(payload);
  qr.make();
  return qr.createDataURL(6, 2);
}

const copyButton = (value: string, label: string) =>
  html`<button class="copy-btn" type="button" data-copy="${value}" aria-label="Sao chép ${label}">${icon("copy")} Sao chép</button>`;

/**
 * Khung chuyển khoản: mã VietQR (đã điền sẵn tài khoản, số tiền, nội dung) + thông tin để chuyển tay.
 * Gắn `enableCopyButtons` lên phần tử cha để các nút "Sao chép" hoạt động.
 */
export function bankTransferPanel(info: BankTransferInfo): SafeHtml {
  const src = qrImage(info.qrPayload);
  return html`<section class="transfer" aria-label="Chuyển khoản qua mã VietQR">
    <div class="transfer__qr">
      <img src="${src}" width="240" height="240" alt="Mã VietQR chuyển ${formatVnd(info.amount)} tới ${info.bankName}, nội dung ${info.content}" />
      <a class="link-btn" href="${src}" download="vietqr-${info.content}.gif">${icon("download")} Lưu ảnh mã QR</a>
    </div>
    <div class="transfer__info">
      <h3 class="transfer__title">Quét mã bằng app ngân hàng</h3>
      <p class="transfer__hint">Mở app ngân hàng bất kỳ → <strong>Quét QR</strong>. Số tiền và nội dung đã được điền sẵn.
        Đang dùng điện thoại? Lưu ảnh mã QR rồi chọn ảnh từ thư viện trong app.</p>
      <dl class="transfer__dl">
        <dt>Ngân hàng</dt><dd>${info.bankName}</dd>
        <dt>Số tài khoản</dt><dd><strong>${info.accountNo}</strong>${copyButton(info.accountNo, "số tài khoản")}</dd>
        <dt>Chủ tài khoản</dt><dd>${info.accountName}</dd>
        <dt>Số tiền</dt><dd><strong>${formatVnd(info.amount)}</strong>${copyButton(String(info.amount), "số tiền")}</dd>
        <dt>Nội dung</dt><dd><strong class="transfer__content">${info.content}</strong>${copyButton(info.content, "nội dung chuyển khoản")}</dd>
      </dl>
      <p class="transfer__note">${icon("info")} Giữ đúng <strong>số tiền</strong> và <strong>nội dung</strong> để cửa hàng đối chiếu.
        Đơn được xác nhận khi chúng tôi nhận được tiền — thường trong vài giờ làm việc.</p>
    </div>
  </section>`;
}

/** Bắt sự kiện các nút "Sao chép" (data-copy) trong `root` — chỉ gắn một lần. */
export function enableCopyButtons(root: HTMLElement) {
  root.addEventListener("click", (e) => {
    const btn = (e.target as Element).closest<HTMLButtonElement>("[data-copy]");
    if (!btn) return;
    const value = btn.dataset.copy ?? "";
    navigator.clipboard
      .writeText(value)
      .then(() => toast(`Đã sao chép: ${value}`))
      .catch(() => toast("Không sao chép được — hãy chọn và sao chép bằng tay.", { type: "warn" }));
  });
}
