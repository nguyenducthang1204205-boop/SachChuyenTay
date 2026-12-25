import { type BookDetail, type Condition } from "@sct/shared";
import { ApiError } from "../api/http.js";
import { initAppShell } from "../layout/app-shell.js";
import { shippingDetailText } from "../stores/shipping.store.js";
import { byId, param, qs, setMeta } from "../lib/dom.js";
import { formatVnd } from "../lib/format.js";
import { html, mount, type SafeHtml } from "../lib/html.js";
import { catalogService } from "../services/catalog.service.js";
import { brandStore, pageTitle } from "../stores/brand.store.js";
import { wishlistStore } from "../stores/wishlist.store.js";
import {
  badges,
  bookCards,
  categoryUrl,
  conditionBadge,
  conditionMeter,
  cover,
  productUrl,
  SOLD_LABEL,
  stars
} from "../ui/book.js";
import { errorState, onRetry, skeletonCards } from "../ui/feedback.js";
import { icon } from "../ui/icons.js";

initAppShell();

const root = byId("product-root");
const relatedWrap = byId("related-wrap");
const bookId = Number(param("id"));

const skeleton = html`<div class="product-skeleton" aria-busy="true" aria-label="Đang tải">
  <div class="skeleton skeleton--block"></div>
  <div>
    <div class="skeleton skeleton--line skeleton--short"></div>
    <div class="skeleton skeleton--title" style="height:40px"></div>
    <div class="skeleton skeleton--line skeleton--short"></div>
    <div class="skeleton skeleton--block" style="margin-top:28px"></div>
    <div class="skeleton skeleton--block" style="margin-top:20px"></div>
  </div>
</div>`;

function notFound(): SafeHtml {
  return html`<div class="not-found">
    <div class="empty-state__icon">${icon("book")}</div>
    <h1>Không tìm thấy cuốn sách</h1>
    <p>Có thể cuốn sách này đã có người mua hoặc đường dẫn chưa chính xác.</p>
    <a class="btn" href="shop.html">Quay lại cửa hàng</a>
  </div>`;
}

function stockNote(b: BookDetail): SafeHtml {
  if (b.stock === 0)
    return html`<p class="stock-note">${icon("info")} Cuốn này đã có người mua. Lưu vào yêu thích để dễ tìm lại khi có bản khác.</p>`;
  if (b.stock === 1)
    return html`<p class="stock-note">${icon("clock")} Chỉ còn 1 bản. Sách cũ hiếm khi về lại đúng bản này.</p>`;
  return html`<p class="stock-note is-ok">${icon("check")} Còn ${b.stock} bản trong kho</p>`;
}

function productView(b: BookDetail, conditions: Condition[]): SafeHtml {
  const cond = conditions.find((c) => c.id === b.condition.id);
  const sold = b.stock === 0;
  const save = b.originalPrice ? b.originalPrice - b.price : 0;

  return html`
    <nav class="breadcrumb product-crumb" aria-label="Breadcrumb">
      <a href="index.html">Trang chủ</a>${icon("chevronRight")}
      <a href="${categoryUrl(b.category.id)}">${b.category.name}</a>${icon("chevronRight")}
      <span aria-current="page">${b.title}</span>
    </nav>
    <div class="product">
      <div class="product__gallery">
        <div class="product__stage">${badges(b)}${cover(b)}</div>
        <div class="product__perks">
          <div>${icon("shield")}<span>Đã kiểm tra 20 tiêu chí</span></div>
          <div>${icon("refresh")}<span>Đổi trả trong 7 ngày nếu sai mô tả</span></div>
          <div>${icon("package")}<span>Bọc giấy kraft khi gửi</span></div>
        </div>
      </div>
      <div class="product__info">
        <a class="product__cat" href="${categoryUrl(b.category.id)}">${b.category.name}</a>
        <h1 class="product__title">${b.title}</h1>
        <p class="product__author">Tác giả: <a href="shop.html?q=${encodeURIComponent(b.author)}">${b.author}</a></p>
        <div class="product__rating">${stars(b.rating)}<strong>${b.rating.toFixed(1)}</strong><span>(${b.reviewCount} đánh giá)</span></div>
        <div class="product__price">
          <strong>${formatVnd(b.price)}</strong>
          ${
            b.originalPrice
              ? html`<s>${formatVnd(b.originalPrice)}</s><span class="badge badge--sale">-${b.discountPercent}%</span>`
              : html`<span class="badge badge--rare">${icon("sparkles")} Sách hiếm</span>`
          }
          ${save ? html`<span class="save">Rẻ hơn giá bìa ${formatVnd(save)}</span>` : null}
        </div>
        <div class="cond-box">
          <div class="cond-box__head"><strong>Phiếu kiểm tra: ${b.condition.label}${cond ? ` (${cond.shortLabel})` : ""}</strong>${conditionBadge(b.condition)}</div>
          ${cond ? conditionMeter(cond.id, cond.level) : null}
          <p>${b.inspectionNote}</p>
        </div>
        <div class="buy-row">
          ${
            sold
              ? null
              : html`<div class="qty" aria-label="Chọn số lượng">
                <button type="button" id="qty-minus" aria-label="Giảm">${icon("minus")}</button>
                <input type="number" id="qty" value="1" min="1" max="${b.stock}" aria-label="Số lượng" />
                <button type="button" id="qty-plus" aria-label="Tăng">${icon("plus")}</button>
              </div>`
          }
          <button class="btn btn--lg" type="button" id="add-btn" data-add-cart="${b.id}" ${sold ? "disabled" : ""}>${icon("bag")}${sold ? ` ${SOLD_LABEL}` : " Thêm vào giỏ"}</button>
          ${sold ? null : html`<button class="btn btn--accent btn--lg" type="button" id="buy-btn" data-add-cart="${b.id}" data-go-checkout="1">Mua ngay</button>`}
        </div>
        ${stockNote(b)}
        <button class="wish-link" type="button" data-wish="${b.id}" aria-pressed="${wishlistStore.has(b.id)}">${icon("heart")} Lưu vào yêu thích</button>
        <dl class="specs">
          <div><dt>Nhà xuất bản</dt><dd>${b.publisher}</dd></div>
          <div><dt>Năm xuất bản</dt><dd>${b.publishedYear ?? "—"}</dd></div>
          <div><dt>Số trang</dt><dd>${b.pages ?? "—"}</dd></div>
          <div><dt>Mã sách</dt><dd>${b.sku}</dd></div>
        </dl>
        <div class="ptabs">
          <div class="ptabs__list" role="tablist" aria-label="Thông tin thêm về sách">
            <button type="button" role="tab" aria-selected="true" aria-controls="tab-desc" id="t-desc">Giới thiệu</button>
            <button type="button" role="tab" aria-selected="false" aria-controls="tab-cond" id="t-cond" tabindex="-1">Các mức tình trạng</button>
            <button type="button" role="tab" aria-selected="false" aria-controls="tab-ship" id="t-ship" tabindex="-1">Giao hàng và đổi trả</button>
          </div>
          <div class="ptabs__panel" role="tabpanel" id="tab-desc" aria-labelledby="t-desc" tabindex="0"><p>${b.description}</p></div>
          <div class="ptabs__panel" role="tabpanel" id="tab-cond" aria-labelledby="t-cond" tabindex="0" hidden>
            <ul>${conditions.map((c) => html`<li>${icon("check")}<span><strong>${c.label} (${c.shortLabel}):</strong> ${c.description}</span></li>`)}</ul>
          </div>
          <div class="ptabs__panel" role="tabpanel" id="tab-ship" aria-labelledby="t-ship" tabindex="0" hidden>
            <ul>
              <li>${icon("truck")}<span data-shipping-detail>${shippingDetailText()}</span></li>
              <li>${icon("refresh")}<span>Đổi trả trong 7 ngày nếu sách không đúng mô tả tình trạng. Hoàn tiền 100%, miễn phí vận chuyển.</span></li>
              <li>${icon("package")}<span>Sách được vệ sinh, bọc giấy kraft và chèn chống sốc trước khi gửi.</span></li>
            </ul>
          </div>
        </div>
      </div>
    </div>`;
}

function bindQuantity(b: BookDetail) {
  const qty = document.getElementById("qty") as HTMLInputElement | null;
  if (!qty) return;
  const addBtn = byId("add-btn");
  const buyBtn = byId("buy-btn");
  const minus = byId<HTMLButtonElement>("qty-minus");
  const plus = byId<HTMLButtonElement>("qty-plus");
  const set = (v: number) => {
    const n = Math.max(1, Math.min(b.stock, Number(v) || 1));
    qty.value = String(n);
    addBtn.dataset.qty = buyBtn.dataset.qty = String(n);
    minus.disabled = n <= 1;
    plus.disabled = n >= b.stock;
  };
  minus.addEventListener("click", () => set(Number(qty.value) - 1));
  plus.addEventListener("click", () => set(Number(qty.value) + 1));
  qty.addEventListener("change", () => set(Number(qty.value)));
  set(1);
}

/** Tab theo mẫu WAI-ARIA: bấm hoặc dùng phím mũi tên / Home / End để chuyển, chỉ tab đang chọn nằm trong thứ tự Tab. */
function bindTabs() {
  const tabs = Array.from(root.querySelectorAll<HTMLElement>('[role="tab"]'));
  const select = (tab: HTMLElement) => {
    tabs.forEach((t) => {
      const on = t === tab;
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
      byId(t.getAttribute("aria-controls")!).hidden = !on;
    });
    tab.focus();
  };
  tabs.forEach((tab, i) => {
    tab.addEventListener("click", () => select(tab));
    tab.addEventListener("keydown", (e) => {
      const steps: Record<string, number> = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 };
      const to = steps[e.key];
      if (to === undefined) return;
      e.preventDefault();
      select(tabs[(to + tabs.length) % tabs.length]!);
    });
  });
}

/** Dữ liệu có cấu trúc cho Google (schema.org Product + BreadcrumbList), cập nhật canonical và thẻ chia sẻ. */
function applySeo(b: BookDetail) {
  const absolute = (path: string) => new URL(path, location.origin).href;
  const url = absolute(productUrl(b));
  qs("#canonical")?.setAttribute("href", url);
  setMeta("description", b.description);
  setMeta("og:title", `${b.title} – ${b.author}`);
  const image = b.cover.imageUrl ? absolute(b.cover.imageUrl) : undefined;
  const data = [
    {
      "@context": "https://schema.org",
      "@type": "Product",
      name: b.title,
      description: b.description,
      sku: b.sku,
      category: b.category.name,
      ...(image ? { image } : {}),
      brand: { "@type": "Brand", name: b.publisher },
      offers: {
        "@type": "Offer",
        url,
        priceCurrency: "VND",
        price: b.price,
        itemCondition: "https://schema.org/UsedCondition",
        availability: b.stock > 0 ? "https://schema.org/InStock" : "https://schema.org/SoldOut",
        seller: { "@type": "Organization", name: brandStore.get().name }
      }
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Trang chủ", item: absolute("/") },
        { "@type": "ListItem", position: 2, name: b.category.name, item: absolute(categoryUrl(b.category.id)) },
        { "@type": "ListItem", position: 3, name: b.title, item: url }
      ]
    }
  ];
  let script = document.getElementById("product-ld");
  if (!script) {
    script = document.createElement("script");
    script.id = "product-ld";
    script.setAttribute("type", "application/ld+json");
    document.head.appendChild(script);
  }
  // textContent không thông dịch HTML; "<" được thoát để chuỗi trong dữ liệu không đóng được thẻ script.
  script.textContent = JSON.stringify(data).replace(/</g, "\\u003c");
}

async function loadRelated(b: BookDetail) {
  const grid = byId("related-grid");
  byId<HTMLAnchorElement>("related-link").href = categoryUrl(b.category.id);
  mount(grid, skeletonCards(4));
  try {
    mount(grid, bookCards(await catalogService.related(b.id, 4)));
  } catch {
    relatedWrap.hidden = true;
  }
}

async function load() {
  if (!Number.isInteger(bookId) || bookId <= 0) {
    mount(root, notFound());
    relatedWrap.hidden = true;
    return;
  }
  mount(root, skeleton);
  try {
    const [book, conditions] = await Promise.all([
      catalogService.book(bookId),
      catalogService.conditions().catch(() => [])
    ]);
    document.title = pageTitle(`${book.title} – ${book.author}`);
    applySeo(book);
    mount(root, productView(book, conditions));
    bindQuantity(book);
    bindTabs();
    void loadRelated(book);
  } catch (err) {
    relatedWrap.hidden = true;
    mount(root, err instanceof ApiError && err.status === 404 ? notFound() : errorState(err, "padding:96px 16px"));
  }
}

onRetry(root, () => void load());
void load();
