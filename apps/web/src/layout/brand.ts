import { DEFAULT_STORE, type StoreSettings } from "@sct/shared";

/**
 * Đưa thông tin cửa hàng (quản trị đặt ở Admin → Cài đặt) lên trang:
 * - chữ: mọi phần tử có `data-brand="<trường>"` (name, tagline, description, hotline, email, address, hours);
 *   trường để trống → ẩn phần tử, hoặc cả dòng `[data-brand-row]` chứa nó;
 * - link: `data-brand-href="tel"` / `"mailto"`; logo: `img[data-brand-logo]`;
 * - tiêu đề tab, thẻ meta, favicon và biến màu CSS.
 * HTML tĩnh viết sẵn thương hiệu mặc định (cho máy tìm kiếm); hàm này thay bằng thông tin hiện hành.
 */

export const DEFAULT_LOGO = "/assets/img/logo.svg";

type TextField = "name" | "tagline" | "description" | "hotline" | "email" | "address" | "hours";

export const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "")}`;
export const logoSrc = (s: StoreSettings) => s.logoUrl || DEFAULT_LOGO;

/** Tên đang hiển thị trong tiêu đề / meta — để lần đổi sau biết thay chuỗi nào. */
let shownName = DEFAULT_STORE.name;
/** Màu thanh trình duyệt viết sẵn trong HTML (mỗi trang có thể khác). */
let defaultThemeColor: string | null | undefined;

export function applyBrand(s: StoreSettings, root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>("[data-brand]").forEach((el) => {
    const value = s[el.dataset.brand as TextField] ?? "";
    el.textContent = value;
    (el.closest<HTMLElement>("[data-brand-row]") ?? el).hidden = !value;
  });
  root.querySelectorAll<HTMLAnchorElement>("a[data-brand-href]").forEach((a) => {
    a.href = a.dataset.brandHref === "tel" ? telHref(s.hotline) : `mailto:${s.email}`;
  });
  root.querySelectorAll<HTMLImageElement>("img[data-brand-logo]").forEach((img) => (img.src = logoSrc(s)));
  if (root === document) applyDocument(s);
}

function applyDocument(s: StoreSettings) {
  if (shownName !== s.name) {
    document.title = document.title.replaceAll(shownName, s.name);
    document.querySelectorAll<HTMLMetaElement>("meta[content]").forEach((m) => {
      if (m.content.includes(shownName)) m.content = m.content.replaceAll(shownName, s.name);
    });
    shownName = s.name;
  }
  const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (icon) {
    icon.href = logoSrc(s);
    if (s.logoUrl) icon.removeAttribute("type");
  }
  applyColors(s.primaryColor, s.accentColor);
}

const mix = (color: string, other: string, percent: number) => `color-mix(in oklab, ${color}, ${other} ${percent}%)`;

/**
 * Màu riêng của cửa hàng: chỉ cần màu chủ đạo + màu nhấn, các sắc độ còn lại (đậm, nhạt, nền, viền) suy ra bằng
 * color-mix. Trùng màu mặc định → bỏ hết, dùng bảng màu đã tinh chỉnh tay trong main.css.
 */
function applyColors(primary: string, accent: string) {
  const root = document.documentElement.style;
  const custom = primary !== DEFAULT_STORE.primaryColor || accent !== DEFAULT_STORE.accentColor;
  const vars: Record<string, string> = {
    "--primary": primary,
    "--primary-600": mix(primary, "black", 22),
    "--primary-50": mix(primary, "white", 85),
    "--deep": mix(primary, "black", 40),
    "--on-deep": mix(primary, "white", 85),
    "--on-deep-2": mix(primary, "white", 62),
    "--bg": mix(primary, "#f2f3f0", 94),
    "--surface": mix(primary, "#fafaf8", 97),
    "--surface-2": mix(primary, "#e8eae6", 90),
    "--line": mix(primary, "#d3d6d1", 88),
    "--line-2": mix(primary, "#bcc1bb", 85),
    "--ring": `0 0 0 3px color-mix(in srgb, ${primary} 22%, transparent)`,
    "--accent": accent,
    "--accent-600": mix(accent, "black", 45),
    "--accent-50": mix(accent, "white", 72)
  };
  for (const [name, value] of Object.entries(vars)) {
    if (custom) root.setProperty(name, value);
    else root.removeProperty(name);
  }
  const theme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (theme) {
    defaultThemeColor ??= theme.content;
    theme.content = custom ? primary : defaultThemeColor;
  }
}
