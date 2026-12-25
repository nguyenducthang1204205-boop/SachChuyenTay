import { PAYMENT_METHOD_LABELS } from "@sct/shared";
import { param } from "../lib/dom.js";
import { html, mount, type SafeHtml } from "../lib/html.js";
import { catalogService } from "../services/catalog.service.js";
import { availablePaymentMethods } from "../services/payment-methods.js";
import { brandStore } from "../stores/brand.store.js";
import { shippingPolicyText } from "../stores/shipping.store.js";
import { categoryUrl } from "../ui/book.js";
import { icon } from "../ui/icons.js";
import { logoSrc, telHref } from "./brand.js";

/** Header, menu di động, khung giỏ trượt và footer — dùng chung cho mọi trang. */

export type PageId = "home" | "shop" | "new" | "sell" | "about" | "product" | "cart" | "account";

const NAV: ReadonlyArray<{ href: string; label: string; page: PageId }> = [
  { href: "index.html", label: "Trang chủ", page: "home" },
  { href: "shop.html", label: "Cửa hàng", page: "shop" },
  { href: "shop.html?sort=newest", label: "Mới về", page: "new" },
  { href: "sell.html", label: "Bán sách cũ", page: "sell" },
  { href: "index.html#ve-chung-toi", label: "Về chúng tôi", page: "about" }
];

/**
 * Logo + tên cửa hàng. Thông tin lấy từ brandStore (Admin → Cài đặt); các thuộc tính data-brand… để
 * applyBrand() cập nhật lại khi quản trị vừa đổi mà trang đang mở bản cũ trong bộ nhớ đệm.
 */
export function brandMark(tag?: string): SafeHtml {
  const s = brandStore.get();
  const tagline = tag
    ? html`<span class="brand__tag">${tag}</span>`
    : html`<span class="brand__tag" data-brand="tagline" ${s.tagline ? null : html`hidden`}>${s.tagline}</span>`;
  return html`<a class="brand" href="index.html">
  <img src="${logoSrc(s)}" alt="" width="40" height="40" data-brand-logo />
  <span><span class="brand__name" data-brand="name">${s.name}</span>${tagline}</span>
</a>`;
}

function headerHtml(page: string | undefined): SafeHtml {
  const s = brandStore.get();
  const q = page === "shop" ? (param("q") ?? "") : "";
  const links = NAV.map(
    (n) =>
      html`<a href="${n.href}" ${n.page === page ? html`class="is-active" aria-current="page"` : null}>${n.label}</a>`
  );
  const mobileLinks = NAV.map(
    (n) =>
      html`<a href="${n.href}" ${n.page === page ? html`class="is-active"` : null}>${n.label}${icon("chevronRight")}</a>`
  );

  return html`
    <div class="topbar"><div class="container">
      <p class="topbar__msg"><span>${icon("truck")}<span data-shipping-policy>${shippingPolicyText()}</span></span><span>${icon("refresh")}Đổi trả trong 7 ngày</span></p>
      <div class="topbar__links"><a href="sell.html">Bán hoặc ký gửi sách</a><a href="${telHref(s.hotline)}" data-brand-href="tel" data-brand-row ${s.hotline ? null : html`hidden`}>Gọi <span data-brand="hotline">${s.hotline}</span></a></div>
    </div></div>
    <header class="site-header" id="header"><div class="container">
      <button class="icon-btn menu-toggle" type="button" aria-label="Mở menu" aria-controls="mobile-nav" aria-expanded="false" data-open-menu>${icon("menu")}</button>
      ${brandMark()}
      <nav class="nav" aria-label="Điều hướng chính">${links}</nav>
      <form class="header-search" action="shop.html" role="search">${icon("search")}
        <label class="visually-hidden" for="header-q">Tìm sách</label>
        <input id="header-q" name="q" type="search" placeholder="Tìm sách, tác giả" value="${q}" autocomplete="off" />
      </form>
      <div class="header-actions">
        <a class="icon-btn" href="account.html" aria-label="Tài khoản của tôi" ${page === "account" ? html`aria-current="page"` : null}>${icon("user")}</a>
        <a class="icon-btn" href="shop.html?wishlist=1" aria-label="Sách yêu thích">${icon("heart")}<span class="count" data-wish-count>0</span></a>
        <button class="icon-btn" type="button" aria-label="Mở giỏ hàng" aria-controls="cart-drawer" data-open-cart>${icon("bag")}<span class="count" data-cart-count>0</span></button>
      </div>
    </div></header>
    <div class="mobile-nav" id="mobile-nav">
      <div class="backdrop" data-close-menu></div>
      <div class="mobile-nav__panel" role="dialog" aria-modal="true" aria-label="Menu">
        <div class="mobile-nav__head">${brandMark()}<button class="icon-btn" type="button" aria-label="Đóng menu" data-close-menu data-autofocus>${icon("x")}</button></div>
        <form class="header-search" action="shop.html" role="search">${icon("search")}
          <input name="q" type="search" placeholder="Tên sách hoặc tác giả" aria-label="Tìm sách" />
        </form>
        <nav>${mobileLinks}</nav>
        <a class="btn btn--ghost" href="account.html">${icon("user")} Tài khoản của tôi</a>
        <a class="btn btn--accent" href="sell.html">Bán sách cho chúng tôi</a>
      </div>
    </div>
    <div class="drawer" id="cart-drawer">
      <div class="backdrop" data-close-cart></div>
      <aside class="drawer__panel" role="dialog" aria-modal="true" aria-labelledby="drawer-title">
        <div class="drawer__head"><h2 id="drawer-title">Giỏ sách của bạn</h2><button class="icon-btn" type="button" aria-label="Đóng giỏ hàng" data-close-cart data-autofocus>${icon("x")}</button></div>
        <div class="drawer__body" data-drawer-body></div>
        <div class="drawer__foot" data-drawer-foot></div>
      </aside>
    </div>`;
}

/** Một dòng liên hệ ở footer; trường trống thì ẩn cả dòng (applyBrand hiện lại khi quản trị điền). */
const contactRow = (name: Parameters<typeof icon>[0], content: SafeHtml, value: string) =>
  html`<li data-brand-row ${value ? null : html`hidden`}>${icon(name)}${content}</li>`;

function footerHtml(): SafeHtml {
  const s = brandStore.get();
  return html`<footer class="site-footer"><div class="container">
    <div class="footer-grid">
      <div>${brandMark()}
        <p class="footer-about" data-brand="description" ${s.description ? null : html`hidden`}>${s.description}</p>
      </div>
      <nav class="footer-col" aria-labelledby="ft-cats"><h2 id="ft-cats">Thể loại</h2><ul data-footer-categories><li><a href="shop.html">Tất cả sách</a></li></ul></nav>
      <nav class="footer-col" aria-labelledby="ft-help"><h2 id="ft-help">Hỗ trợ</h2><ul>
        <li><a href="sell.html">Bán hoặc ký gửi sách</a></li>
        <li><a href="index.html#tinh-trang">Ba mức tình trạng</a></li>
        <li><a href="sell.html#faq">Câu hỏi thường gặp</a></li>
        <li><a href="sell.html#doi-tra">Đổi trả trong 7 ngày</a></li>
        <li><a href="account.html">Theo dõi đơn hàng</a></li>
      </ul></nav>
      <div class="footer-col"><h2>Liên hệ</h2><ul class="footer-contact">
        ${contactRow("pin", html`<span data-brand="address">${s.address}</span>`, s.address)}
        ${contactRow("phone", html`<a href="${telHref(s.hotline)}" data-brand-href="tel" data-brand="hotline">${s.hotline}</a>`, s.hotline)}
        ${contactRow("mail", html`<a href="mailto:${s.email}" data-brand-href="mailto" data-brand="email">${s.email}</a>`, s.email)}
        ${contactRow("clock", html`<span data-brand="hours">${s.hours}</span>`, s.hours)}
      </ul></div>
    </div>
    <div class="footer-bottom"><span>© ${new Date().getFullYear()} <span data-brand="name">${s.name}</span></span>
      <ul class="payments" aria-label="Cách thanh toán" data-footer-payments><li>${PAYMENT_METHOD_LABELS.cod}</li></ul>
    </div>
  </div></footer>`;
}

function replace(id: string, content: SafeHtml) {
  const el = document.getElementById(id);
  if (el) el.outerHTML = content.value;
}

export function renderSiteChrome(page: string | undefined): void {
  replace("site-header", headerHtml(page));
  replace("site-footer", footerHtml());

  // Danh sách thể loại ở footer tải bất đồng bộ; lỗi thì giữ link "Tất cả sách".
  catalogService
    .categories()
    .then((cats) => {
      mount(
        document.querySelector("[data-footer-categories]"),
        cats.slice(0, 5).map((c) => html`<li><a href="${categoryUrl(c.id)}">${c.name}</a></li>`)
      );
    })
    .catch(() => undefined);

  // Footer chỉ liệt kê những cách thanh toán cửa hàng đang mở.
  void availablePaymentMethods().then((methods) =>
    mount(
      document.querySelector("[data-footer-payments]"),
      methods.map((m) => html`<li>${PAYMENT_METHOD_LABELS[m]}</li>`)
    )
  );
}
