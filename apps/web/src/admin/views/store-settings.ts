import { BRAND_IMAGE_MAX_BYTES, BRAND_IMAGE_MAX_DIMENSION, storeSettingsSchema, type StoreSettings } from "@sct/shared";
import { ApiError } from "../../api/http.js";
import { contrastRatio } from "../../lib/color.js";
import { html, mount, type SafeHtml } from "../../lib/html.js";
import { compressImage, ImageProcessingError } from "../../lib/image.js";
import { logoSrc } from "../../layout/brand.js";
import { brandStore } from "../../stores/brand.store.js";
import { applyServerErrors, setFieldError } from "../../ui/forms.js";
import { icon } from "../../ui/icons.js";
import { toast } from "../../ui/toast.js";
import { adminApi } from "../admin.api.js";
import { toastError } from "../admin.ui.js";

/**
 * Thông tin cửa hàng: tên, khẩu hiệu, liên hệ, logo, màu. Lưu xong là cửa hàng đổi theo ngay
 * (khách đang mở trang sẽ thấy ở lần tải trang kế tiếp).
 */

type TextKey = "name" | "tagline" | "description" | "hotline" | "email" | "address" | "hours";
type ColorKey = "primaryColor" | "accentColor";

const INK = "#18241f";

function text(
  name: TextKey,
  label: string,
  value: string,
  o: { req?: boolean; hint?: string; full?: boolean; multiline?: boolean } = {}
): SafeHtml {
  const control = o.multiline
    ? html`<textarea class="textarea" id="b-${name}" name="${name}" rows="3">${value}</textarea>`
    : html`<input class="input" id="b-${name}" name="${name}" value="${value}" />`;
  return html`<div class="field ${o.full ? "full" : ""}">
    <label for="b-${name}">${label}${o.req ? html` <span class="req" aria-hidden="true">*</span>` : null}</label>
    ${control}${o.hint ? html`<span class="hint">${o.hint}</span>` : null}<span class="error"></span></div>`;
}

function color(name: ColorKey, label: string, value: string, hint: string): SafeHtml {
  return html`<div class="field"><label for="b-${name}">${label}</label>
    <div class="adm-color"><input type="color" value="${value}" data-color-for="${name}" aria-label="${label}" />
      <input class="input" id="b-${name}" name="${name}" value="${value}" maxlength="7" /></div>
    <span class="hint">${hint}</span><span class="error"></span></div>`;
}

/** Cảnh báo (không chặn lưu) khi chữ trên nền màu đã chọn khó đọc. */
function contrastWarnings(primary: string, accent: string): string[] {
  const valid = /^#[0-9a-f]{6}$/i;
  const out: string[] = [];
  if (valid.test(primary) && contrastRatio("#ffffff", primary) < 4.5)
    out.push("Màu chủ đạo hơi nhạt: chữ trắng trên nút sẽ khó đọc. Nên chọn màu đậm hơn.");
  if (valid.test(accent) && contrastRatio(INK, accent) < 4.5)
    out.push("Màu nhấn hơi tối: chữ đen trên nút “Mua ngay” sẽ khó đọc. Nên chọn màu sáng hơn.");
  return out;
}

export async function storeSettingsSection(wrap: HTMLElement): Promise<void> {
  let current = await adminApi.settings.store();
  let logoUrl = current.logoUrl;

  function render(s: StoreSettings) {
    logoUrl = s.logoUrl;
    mount(
      wrap,
      html`<h2>${icon("sparkles")} Thông tin cửa hàng</h2>
      <p class="adm-help">Tên, liên hệ, logo và màu hiển thị trên toàn bộ cửa hàng.</p>
      <form id="store-form" novalidate class="adm-settings__form">
        <div class="form-grid">
          ${text("name", "Tên cửa hàng", s.name, { req: true })}
          ${text("tagline", "Khẩu hiệu ngắn", s.tagline, { hint: "Dòng chữ nhỏ dưới tên, ví dụ “Nhà sách cũ”." })}
          ${text("description", "Giới thiệu", s.description, { full: true, multiline: true, hint: "Hiện ở chân trang." })}
          ${text("hotline", "Số điện thoại", s.hotline)}
          ${text("email", "Email liên hệ", s.email)}
          ${text("address", "Địa chỉ", s.address, { full: true })}
          ${text("hours", "Giờ làm việc", s.hours, { full: true, hint: "Để trống mục nào thì mục đó không hiện trên cửa hàng." })}
        </div>

        <div class="field"><span class="label">Logo</span>
          <div class="adm-logo">
            <img src="${logoSrc(s)}" alt="Logo hiện tại" width="56" height="56" data-logo-preview />
            <div class="adm-upload">
              <label class="btn btn--ghost btn--sm">${icon("camera")} <span data-logo-label>Tải logo lên</span>
                <input type="file" accept="image/png,image/webp,image/jpeg" data-logo-file hidden /></label>
              <button class="btn btn--ghost btn--sm" type="button" data-logo-reset ${s.logoUrl ? "" : "hidden"}>Dùng logo mặc định</button>
            </div>
          </div>
          <span class="hint">Ảnh vuông, PNG/WEBP/JPEG (nền trong suốt càng đẹp), được nén còn tối đa ${BRAND_IMAGE_MAX_DIMENSION}px.</span>
        </div>

        <div class="form-grid">
          ${color("primaryColor", "Màu chủ đạo", s.primaryColor, "Nút bấm, link, thanh trên cùng.")}
          ${color("accentColor", "Màu nhấn", s.accentColor, "Nhãn giá, nút “Mua ngay”, điểm nhấn.")}
        </div>
        <div class="adm-brand-preview" data-brand-preview></div>

        <div class="adm-sticky-actions">
          <button class="btn btn--ghost" type="button" data-reset>Hoàn tác</button>
          <button class="btn" type="submit">${icon("check")} Lưu thông tin cửa hàng</button>
        </div>
      </form>`
    );
    preview();
  }

  const form = () => wrap.querySelector<HTMLFormElement>("#store-form")!;
  const field = (name: string) => form().querySelector<HTMLInputElement | HTMLTextAreaElement>(`[name="${name}"]`)!;

  function read(): StoreSettings {
    const v = (name: TextKey | ColorKey) => field(name).value;
    return {
      name: v("name"),
      tagline: v("tagline"),
      description: v("description"),
      hotline: v("hotline"),
      email: v("email").trim(),
      address: v("address"),
      hours: v("hours"),
      logoUrl,
      primaryColor: v("primaryColor"),
      accentColor: v("accentColor")
    };
  }

  /** Xem trước nhỏ: thanh header + nút + nhãn giá với màu đang chọn. */
  function preview() {
    const s = read();
    const warnings = contrastWarnings(s.primaryColor, s.accentColor);
    const valid = (c: string) => (/^#[0-9a-f]{6}$/i.test(c) ? c : undefined);
    const style = `--pv-primary:${valid(s.primaryColor) ?? current.primaryColor};--pv-accent:${valid(s.accentColor) ?? current.accentColor}`;
    mount(
      wrap.querySelector("[data-brand-preview]"),
      html`<div class="adm-brand-preview__box" style="${style}" aria-hidden="true">
        <div class="adm-brand-preview__bar"><img src="${logoUrl || logoSrc({ ...s, logoUrl: "" })}" alt="" width="28" height="28" /><strong>${s.name || "Tên cửa hàng"}</strong></div>
        <div class="adm-brand-preview__body">
          <span class="adm-brand-preview__btn">Thêm vào giỏ</span>
          <span class="adm-brand-preview__buy">Mua ngay</span>
          <span class="adm-brand-preview__link">Xem cả kệ sách</span>
        </div>
      </div>
      ${warnings.map((w) => html`<p class="adm-alert">${icon("alert")}<span>${w}</span></p>`)}`
    );
  }

  wrap.addEventListener("input", (e) => {
    const t = e.target as HTMLInputElement;
    if (t.dataset.colorFor) field(t.dataset.colorFor).value = t.value;
    else if (t.name) {
      setFieldError(t, null);
      const picker = wrap.querySelector<HTMLInputElement>(`[data-color-for="${t.name}"]`);
      if (picker && /^#[0-9a-f]{6}$/i.test(t.value)) picker.value = t.value;
    }
    preview();
  });

  wrap.addEventListener("change", async (e) => {
    const input = e.target as HTMLInputElement;
    if (!input.matches("[data-logo-file]") || !input.files?.[0]) return;
    const label = wrap.querySelector<HTMLElement>("[data-logo-label]")!;
    label.textContent = "Đang nén & tải lên…";
    try {
      const image = await compressImage(input.files[0], {
        maxDimension: BRAND_IMAGE_MAX_DIMENSION,
        maxBytes: BRAND_IMAGE_MAX_BYTES
      });
      logoUrl = (await adminApi.uploads.logo(image)).url;
      wrap.querySelector<HTMLImageElement>("[data-logo-preview]")!.src = logoUrl;
      wrap.querySelector<HTMLElement>("[data-logo-reset]")!.hidden = false;
      preview();
      toast("Đã tải logo lên. Nhớ bấm lưu.");
    } catch (err) {
      if (err instanceof ImageProcessingError) toast(err.message, { type: "warn" });
      else toastError(err, "Chưa tải được logo lên, vui lòng thử lại.");
    } finally {
      label.textContent = "Tải logo lên";
      input.value = "";
    }
  });

  wrap.addEventListener("click", (e) => {
    const target = e.target as Element;
    if (target.closest("[data-reset]")) return render(current);
    if (target.closest("[data-logo-reset]")) {
      logoUrl = "";
      wrap.querySelector<HTMLImageElement>("[data-logo-preview]")!.src = logoSrc(read());
      (target.closest("[data-logo-reset]") as HTMLElement).hidden = true;
      preview();
    }
  });

  wrap.addEventListener("submit", async (e) => {
    e.preventDefault();
    const parsed = storeSettingsSchema.safeParse(read());
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const el = form().querySelector<HTMLInputElement>(`[name="${String(issue.path[0])}"]`);
        if (el) setFieldError(el, issue.message);
      }
      form().querySelector<HTMLElement>(".has-error input, .has-error textarea")?.focus();
      return;
    }
    const button = form().querySelector<HTMLButtonElement>("button[type=submit]")!;
    button.disabled = true;
    try {
      current = await adminApi.settings.updateStore(parsed.data);
      brandStore.set(current); // trang quản trị (và tab cửa hàng mở sau) dùng ngay thông tin mới
      toast("Đã lưu thông tin cửa hàng.");
      render(current);
    } catch (err) {
      button.disabled = false;
      if (!(err instanceof ApiError && applyServerErrors(form(), err.problem?.errors))) toastError(err);
    }
  });

  render(current);
}
