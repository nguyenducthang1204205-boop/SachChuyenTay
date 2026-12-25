import type { BookSummary, ConditionId } from "@sct/shared";
import { formatVnd } from "../lib/format.js";
import { html, type SafeHtml } from "../lib/html.js";
import { wishlistStore } from "../stores/wishlist.store.js";
import { icon } from "./icons.js";

/** Component hiển thị liên quan tới sách. Thuần: nhận dữ liệu → trả về HTML an toàn. */

export const productUrl = (book: Pick<BookSummary, "id">) => `product.html?id=${book.id}`;
export const categoryUrl = (categoryId: string) => `shop.html?cat=${encodeURIComponent(categoryId)}`;

/** Nhãn sách đã bán — dùng chung cho thẻ sách, nút thêm giỏ và trang chi tiết. */
export const SOLD_LABEL = "Đã có người mua";

type CoverBook = Pick<BookSummary, "title" | "author" | "publisher" | "cover">;

/** Bìa sách: ảnh thật nếu có, nếu không vẽ bằng CSS từ màu trong dữ liệu. */
export function cover(book: CoverBook, { small = false } = {}): SafeHtml {
  const { cover: c } = book;
  if (c.imageUrl) {
    return html`<div class="cover${small ? " cover--sm" : ""}">
      <img src="${c.imageUrl}" alt="Bìa sách ${book.title}" loading="lazy" decoding="async" width="400" height="600" />
    </div>`;
  }
  const style = `--c1:${c.from};--c2:${c.to}${c.ink ? `;--cv-ink:${c.ink}` : ""}`;
  return html`<div class="cover cover--p${c.pattern}${small ? " cover--sm" : ""}" style="${style}" role="img" aria-label="Bìa sách ${book.title}">
    <span class="cover__deco"></span>
    <div class="cover__inner">
      <span class="cover__author">${book.author}</span>
      <span class="cover__title">${book.title}</span>
      <span class="cover__pub">${book.publisher}</span>
    </div>
  </div>`;
}

/** Số giả ngẫu nhiên nhưng cố định theo id: cùng một cuốn luôn có cùng độ dày/chiều cao gáy. */
const seeded = (id: number, salt: number) => {
  const x = Math.sin(id * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

/** Giá rút gọn cho nhãn dán trên gáy: 59.000 ₫ → "59k". */
const shortPrice = (vnd: number) => (vnd >= 1000 ? `${Math.round(vnd / 1000)}k` : formatVnd(vnd));

/**
 * Gáy sách trên kệ trang chủ. Màu lấy từ bìa; dày mỏng và cao thấp khác nhau theo id để kệ trông tự nhiên.
 * Tên truy cập của link đọc đủ: tên sách, tác giả, giá, tình trạng.
 */
export function spine(book: BookSummary, index = 0): SafeHtml {
  const { cover: c } = book;
  const width = Math.round(32 + seeded(book.id, 1) * 26 + Math.min(book.title.length, 40) * 0.3);
  const height = Math.round(80 + seeded(book.id, 2) * 20);
  const style = `--c1:${c.from};--c2:${c.to};--cv-ink:${c.ink ?? "#fff"};--w:${width}px;--h:${height}%;--i:${index}`;
  return html`<li><a class="spine" href="${productUrl(book)}" style="${style}">
    <span class="spine__title">${book.title}</span>
    <span class="spine__author">${book.author}</span>
    <span class="spine__price" aria-hidden="true">${shortPrice(book.price)}</span>
    <span class="visually-hidden">, ${formatVnd(book.price)}, tình trạng ${book.condition.label}</span>
  </a></li>`;
}

/** Gáy giữ chỗ khi đang tải, để kệ không nhảy chiều cao (CLS). */
export const spineSkeletons = (count: number): SafeHtml[] =>
  Array.from(
    { length: count },
    (_, i) =>
      html`<li aria-hidden="true"><span class="spine spine--skeleton" style="--w:${36 + ((i * 7) % 20)}px;--h:${80 + ((i * 13) % 20)}%"></span></li>`
  );

export const conditionBadge = (condition: { id: ConditionId; label: string }) =>
  html`<span class="cond cond--${condition.id}">${condition.label}</span>`;

export function conditionMeter(conditionId: ConditionId, level: number): SafeHtml {
  const segments = [1, 2, 3, 4, 5].map((i) => html`<i class="${i <= level ? "on" : ""}"></i>`);
  // Màu vạch lấy từ biến --cond-dot của lớp cond--<id> (giống chấm màu của nhãn tình trạng).
  return html`<div class="meter cond--${conditionId}" aria-hidden="true">${segments}</div>`;
}

export function stars(rating: number): SafeHtml {
  const items = [1, 2, 3, 4, 5].map((i) => icon("star", `icon--fill${rating >= i - 0.25 ? "" : " is-empty"}`));
  return html`<span class="stars" aria-label="${rating} trên 5 sao">${items}</span>`;
}

export function badges(book: BookSummary): SafeHtml {
  const isRare = book.tags.includes("rare");
  let main: SafeHtml | null = null;
  if (book.stock === 0) main = html`<span class="badge badge--sold">${SOLD_LABEL}</span>`;
  else if (isRare) main = html`<span class="badge badge--rare">${icon("sparkles")} Sách hiếm</span>`;
  const loved =
    book.tags.includes("bestseller") && book.stock > 0 ? html`<span class="badge">Được yêu thích</span>` : null;
  return html`<div class="book-card__badges">${main}${loved}</div>`;
}

export function price(book: Pick<BookSummary, "price" | "originalPrice" | "discountPercent">): SafeHtml {
  return html`<div class="price">
    <strong>${formatVnd(book.price)}</strong>${book.originalPrice ? html`<s><span class="visually-hidden">Giá bìa </span>${formatVnd(book.originalPrice)}</s>` : null}${
      book.discountPercent > 0 ? html`<span class="price__off">-${book.discountPercent}%</span>` : null
    }
  </div>`;
}

export function bookCard(book: BookSummary): SafeHtml {
  const sold = book.stock === 0;
  const wished = wishlistStore.has(book.id);
  return html`<article class="book-card${sold ? " is-sold" : ""}">
    <div class="book-card__media">${badges(book)}${cover(book, { small: true })}</div>
    <button class="book-card__wish" type="button" data-wish="${book.id}" aria-pressed="${wished}" aria-label="Lưu “${book.title}” vào yêu thích">${icon("heart")}</button>
    <div class="book-card__body">
      <h3 class="book-card__title"><a href="${productUrl(book)}">${book.title}</a></h3>
      <p class="book-card__author">${book.author}</p>
      <div class="book-card__meta">${conditionBadge(book.condition)}<span class="book-card__cat">${book.category.name}</span></div>
      <div class="book-card__foot">
        ${price(book)}
        <button class="add-btn" type="button" data-add-cart="${book.id}" ${sold ? "disabled" : ""} aria-label="${sold ? SOLD_LABEL : `Thêm “${book.title}” vào giỏ`}">${icon(sold ? "check" : "bag")}</button>
      </div>
    </div>
  </article>`;
}

export const bookCards = (books: readonly BookSummary[]) => books.map(bookCard);
