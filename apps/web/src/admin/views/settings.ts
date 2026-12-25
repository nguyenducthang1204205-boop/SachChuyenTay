import { calculateTotals, shippingSettingsSchema, type ShippingSettings } from "@sct/shared";
import { formatVnd } from "../../lib/format.js";
import { html, mount } from "../../lib/html.js";
import { setFieldError } from "../../ui/forms.js";
import { icon } from "../../ui/icons.js";
import { toast } from "../../ui/toast.js";
import { adminApi } from "../admin.api.js";
import { pageHead, toastError } from "../admin.ui.js";
import { storeSettingsSection } from "./store-settings.js";

/** Vài giá trị đơn mẫu để quản trị thấy ngay phí sẽ tính thế nào. */
const SAMPLE_SUBTOTALS = [80_000, 200_000, 350_000, 600_000];

/** Số tiền nhập tay: bỏ dấu chấm/phẩy/khoảng trắng ("25.000" → 25000). Trống → null. */
const parseMoney = (raw: string): number | null => {
  const digits = raw.replace(/[.,\s₫đ]/gi, "");
  return digits === "" ? null : Number(digits);
};

export async function settingsView(root: HTMLElement) {
  document.title = "Cài đặt — Quản trị";
  mount(
    root,
    html`${pageHead("Cài đặt", "Thông tin cửa hàng và phí giao hàng.")}
    <div class="adm-settings-grid">
      <section class="adm-card adm-settings" data-store><p class="adm-help">Đang tải…</p></section>
      <section class="adm-card adm-settings" data-wrap><p class="adm-help">Đang tải…</p></section>
    </div>`
  );
  const store = storeSettingsSection(root.querySelector<HTMLElement>("[data-store]")!);
  store.catch(() => undefined); // lỗi (nếu có) vẫn được ném lại ở "await store" cuối hàm
  const wrap = root.querySelector<HTMLElement>("[data-wrap]")!;
  let current: ShippingSettings = await adminApi.settings.shipping();

  function render(s: ShippingSettings) {
    const hasFree = s.freeShippingThreshold !== null;
    mount(
      wrap,
      html`<h2>${icon("truck")} Phí giao hàng</h2>
      <p class="adm-help">Áp dụng cho các đơn đặt từ bây giờ; đơn đã đặt giữ nguyên phí cũ.</p>
      <form id="ship-form" novalidate class="adm-settings__form">
        <div class="field"><label for="s-fee">Phí giao hàng đồng giá (đ)</label>
          <input class="input" id="s-fee" name="shippingFee" inputmode="numeric" value="${s.shippingFee}" />
          <span class="hint">Nhập 0 nếu muốn miễn phí giao hàng cho mọi đơn.</span><span class="error"></span></div>
        <label class="adm-check"><input type="checkbox" name="hasFree" ${hasFree ? "checked" : ""} />
          Miễn phí giao hàng khi tiền sách đạt một mức</label>
        <div class="field" ${hasFree ? "" : "hidden"} data-threshold>
          <label for="s-threshold">Miễn phí cho đơn từ (đ)</label>
          <input class="input" id="s-threshold" name="freeShippingThreshold" inputmode="numeric" value="${s.freeShippingThreshold ?? ""}" />
          <span class="hint">Tính trên tiền sách, trước khi trừ mã giảm giá.</span><span class="error"></span></div>
        <div class="adm-settings__preview" data-preview></div>
        <div class="adm-sticky-actions">
          <button class="btn btn--ghost" type="button" data-reset>Hoàn tác</button>
          <button class="btn" type="submit">${icon("check")} Lưu cài đặt</button>
        </div>
      </form>`
    );
    preview();
  }

  const form = () => wrap.querySelector<HTMLFormElement>("#ship-form")!;
  const input = (name: string) => form().querySelector<HTMLInputElement>(`[name="${name}"]`)!;

  function read(): { shippingFee: number | null; freeShippingThreshold: number | null } {
    return {
      shippingFee: parseMoney(input("shippingFee").value),
      freeShippingThreshold: input("hasFree").checked ? parseMoney(input("freeShippingThreshold").value) : null
    };
  }

  function preview() {
    const parsed = shippingSettingsSchema.safeParse(read());
    const el = wrap.querySelector("[data-preview]");
    if (!parsed.success) return mount(el, null);
    mount(
      el,
      html`<p class="adm-help">Xem trước phí giao hàng khách sẽ trả:</p>
      <ul>${SAMPLE_SUBTOTALS.map((subtotal) => {
        const t = calculateTotals({
          lines: [{ unitPrice: subtotal, originalPrice: null, quantity: 1 }],
          shipping: parsed.data
        });
        return html`<li><span>Đơn ${formatVnd(subtotal)}</span><strong>${t.shippingFee ? formatVnd(t.shippingFee) : "Miễn phí"}</strong></li>`;
      })}</ul>`
    );
  }

  wrap.addEventListener("input", (e) => {
    const t = e.target as HTMLInputElement;
    if (t.name === "hasFree") {
      wrap.querySelector<HTMLElement>("[data-threshold]")!.hidden = !t.checked;
      if (t.checked && !input("freeShippingThreshold").value) input("freeShippingThreshold").value = "300000";
    }
    if (t.name && t.type !== "checkbox") setFieldError(t, null);
    preview();
  });

  wrap.addEventListener("click", (e) => {
    if ((e.target as Element).closest("[data-reset]")) render(current);
  });

  wrap.addEventListener("submit", async (e) => {
    e.preventDefault();
    const payload = read();
    const parsed = shippingSettingsSchema.safeParse(payload);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const name = String(issue.path[0]);
        const el = form().querySelector<HTMLInputElement>(`[name="${name}"]`);
        if (el)
          setFieldError(el, payload[name as keyof typeof payload] === null ? "Vui lòng nhập số tiền" : issue.message);
      }
      return;
    }
    const button = form().querySelector<HTMLButtonElement>("button[type=submit]")!;
    button.disabled = true;
    try {
      current = await adminApi.settings.updateShipping(parsed.data);
      toast("Đã lưu phí giao hàng.");
      render(current);
    } catch (err) {
      button.disabled = false;
      toastError(err);
    }
  });

  render(current);
  await store;
}
