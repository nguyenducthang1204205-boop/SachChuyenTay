import { html } from "../lib/html.js";
import { catalogService } from "../services/catalog.service.js";
import { brandStore } from "../stores/brand.store.js";
import { cartStore, type AddResult } from "../stores/cart.store.js";
import { shippingDetailText, shippingPolicyText, shippingStore } from "../stores/shipping.store.js";
import { wishlistStore } from "../stores/wishlist.store.js";
import { hydrateIcons } from "../ui/icons.js";
import { toast } from "../ui/toast.js";
import { applyBrand } from "./brand.js";
import { renderCartDrawer } from "./cart-drawer.js";
import { closeOverlay, openOverlay } from "./overlay.js";
import { renderSiteChrome } from "./site-chrome.js";

/**
 * Khung ứng dụng dùng chung: dựng header/footer, gắn các hành vi toàn cục
 * (thêm giỏ, yêu thích, mở giỏ/menu) bằng event delegation qua thuộc tính data-*.
 * Mỗi trang chỉ cần gọi `initAppShell()` rồi lo phần nội dung của riêng mình.
 */

const $ = (id: string) => document.getElementById(id);

function updateCounts(bump: boolean) {
  const cartCount = cartStore.count();
  document.querySelectorAll<HTMLElement>("[data-cart-count]").forEach((el) => {
    el.textContent = String(cartCount);
    el.classList.toggle("is-on", cartCount > 0);
    if (bump) {
      el.classList.remove("bump");
      void el.offsetWidth; // restart animation
      el.classList.add("bump");
    }
  });
  const wishCount = wishlistStore.count();
  document.querySelectorAll<HTMLElement>("[data-wish-count]").forEach((el) => {
    el.textContent = String(wishCount);
    el.classList.toggle("is-on", wishCount > 0);
  });
}

function notifyAdd(result: AddResult, title: string, stock: number) {
  if (result.ok) {
    toast(html`Đã thêm “${title}” vào giỏ`, { action: html`<a href="#" data-open-cart>Xem giỏ</a>` });
  } else if (result.reason === "max") {
    toast(`Cuốn này chỉ còn ${stock} bản — bạn đã chọn đủ rồi.`, { type: "warn" });
  } else {
    toast("Rất tiếc, cuốn sách này vừa có người mua.", { type: "warn" });
  }
}

function handleClick(e: MouseEvent) {
  const target = e.target as Element;

  const add = target.closest<HTMLElement>("[data-add-cart]");
  if (add) {
    e.preventDefault();
    const book = catalogService.known(Number(add.dataset.addCart));
    if (!book) return toast("Không tìm thấy thông tin sách, vui lòng tải lại trang.", { type: "warn" });
    const result = cartStore.add(book, Number(add.dataset.qty ?? 1));
    notifyAdd(result, book.title, book.stock);
    if (add.dataset.goCheckout && (result.ok || result.reason === "max")) location.href = "cart.html";
    return;
  }

  const wish = target.closest<HTMLElement>("[data-wish]");
  if (wish) {
    e.preventDefault();
    const id = Number(wish.dataset.wish);
    const added = wishlistStore.toggle(id);
    document.querySelectorAll(`[data-wish="${id}"]`).forEach((el) => el.setAttribute("aria-pressed", String(added)));
    toast(added ? "Đã lưu vào danh sách yêu thích" : "Đã bỏ khỏi danh sách yêu thích");
    return;
  }

  const openCart = target.closest<HTMLElement>("[data-open-cart]");
  if (openCart) {
    e.preventDefault();
    renderCartDrawer(); // openOverlay tự đóng menu di động nếu đang mở
    openOverlay($("cart-drawer"), openCart);
    return;
  }
  if (target.closest("[data-close-cart]")) return closeOverlay($("cart-drawer"));

  const openMenu = target.closest<HTMLElement>("[data-open-menu]");
  if (openMenu) return openOverlay($("mobile-nav"), openMenu);
  if (target.closest("[data-close-menu]") || target.closest(".mobile-nav nav a")) return closeOverlay($("mobile-nav"));

  // Nút trong giỏ trượt
  const qty = target.closest<HTMLElement>(".drawer [data-qty]");
  if (qty) {
    const id = Number(qty.dataset.qty);
    const line = cartStore.get(id);
    if (line) cartStore.setQuantity(id, line.quantity + Number(qty.dataset.delta));
    return;
  }
  const remove = target.closest<HTMLElement>(".drawer [data-remove]");
  if (remove) cartStore.remove(Number(remove.dataset.remove));
}

export function initAppShell(): void {
  renderSiteChrome(document.body.dataset.page);
  hydrateIcons();

  document.addEventListener("click", handleClick);

  cartStore.subscribe(() => {
    updateCounts(true);
    renderCartDrawer();
  });
  wishlistStore.subscribe(() => updateCounts(false));
  // Quản trị vừa đổi phí giao hàng → cập nhật các câu mô tả và giỏ trượt.
  const fillShippingText = () => {
    document.querySelectorAll("[data-shipping-policy]").forEach((el) => (el.textContent = shippingPolicyText()));
    document.querySelectorAll("[data-shipping-detail]").forEach((el) => (el.textContent = shippingDetailText()));
  };
  fillShippingText(); // chữ trong HTML tĩnh (ví dụ dải cam kết ở trang chủ) có ngay, không chờ server
  shippingStore.subscribe(() => {
    fillShippingText();
    renderCartDrawer();
  });
  void shippingStore.load();

  // Thông tin cửa hàng (tên, liên hệ, logo, màu) do quản trị đặt: áp ngay bản đã biết, cập nhật khi server khác.
  applyBrand(brandStore.get());
  brandStore.subscribe(() => applyBrand(brandStore.get()));
  void brandStore.load();

  updateCounts(false);
}
