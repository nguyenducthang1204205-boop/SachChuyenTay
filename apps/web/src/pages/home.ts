import { subscribeSchema, type BookListParams } from "@sct/shared";
import { ApiError, isAbort } from "../api/http.js";
import { engagementApi } from "../api/endpoints.js";
import { initAppShell } from "../layout/app-shell.js";
import { byId } from "../lib/dom.js";
import { formatNumber } from "../lib/format.js";
import { html, mount } from "../lib/html.js";
import { catalogService } from "../services/catalog.service.js";
import { bookCards, categoryUrl, conditionBadge, conditionMeter, spine, spineSkeletons } from "../ui/book.js";
import { errorState, onRetry, skeletonCards } from "../ui/feedback.js";
import { icon } from "../ui/icons.js";
import { toast } from "../ui/toast.js";

initAppShell();

/** Số gáy sách trên kệ ở đầu trang. */
const SHELF_SIZE = 24;

const NEW_ARRIVAL_TABS: Record<string, BookListParams["category"]> = {
  all: undefined,
  "van-hoc": ["vhvn", "vhnn"],
  kynang: ["kynang"],
  thieunhi: ["thieunhi"]
};

/* ---------- Kệ sách (đầu trang) ---------- */
async function loadShelf() {
  const shelf = byId("hero-shelf");
  // Kệ chỉ là lối vào nhanh; trống hoặc lỗi thì ẩn đi, phần còn lại của trang vẫn dùng được.
  const hideShelf = () => shelf.closest(".shelf-wrap")?.setAttribute("hidden", "");
  mount(shelf, spineSkeletons(18));
  try {
    const { data, meta } = await catalogService.books({ sort: "newest", inStock: true, pageSize: SHELF_SIZE });
    if (!data.length) return hideShelf();
    mount(shelf, data.map(spine));
    shelf.classList.add("is-loaded");
    setFact("books", meta.total);
  } catch {
    hideShelf();
  } finally {
    shelf.removeAttribute("aria-busy");
  }
}

/* ---------- Số liệu thật (từ kho) ---------- */
const facts: { books?: number; categories?: number } = {};

function setFact(key: "books" | "categories", value: number) {
  facts[key] = value;
  document.querySelectorAll<HTMLElement>(`[data-fact="${key}"]`).forEach((el) => {
    el.textContent = formatNumber(value);
  });
  if (facts.books !== undefined && facts.categories !== undefined) {
    mount(
      byId("hero-facts"),
      html`Đang có <strong>${formatNumber(facts.books)}</strong> đầu sách còn hàng, thuộc <strong>${formatNumber(facts.categories)}</strong> thể loại.`
    );
  }
}

/* ---------- Mục lục thể loại ---------- */
async function loadCategories() {
  const list = byId("cat-grid");
  list.classList.add("toc--skeleton");
  mount(
    list,
    Array.from({ length: 8 }, () => html`<li aria-hidden="true"></li>`)
  );
  try {
    const cats = await catalogService.categories();
    mount(
      list,
      cats.map(
        (c) => html`<li><a href="${categoryUrl(c.id)}">
          <span class="toc__name">${c.name}</span><span class="toc__dots" aria-hidden="true"></span>
          <span class="toc__count">${formatNumber(c.bookCount)} cuốn</span>
        </a></li>`
      )
    );
    setFact("categories", cats.length);
  } catch (err) {
    mount(list, html`<li class="toc__full">${errorState(err, "")}</li>`);
  } finally {
    list.classList.remove("toc--skeleton");
  }
}

/* ---------- Mới lên kệ (lọc theo thể loại) ---------- */
let newArrivalsController: AbortController | null = null;
let currentTab = "all";

async function loadNewArrivals(tab: string) {
  currentTab = tab;
  newArrivalsController?.abort();
  const controller = (newArrivalsController = new AbortController());
  const grid = byId("new-grid");
  grid.setAttribute("aria-busy", "true");
  mount(grid, skeletonCards(8));
  try {
    const { data } = await catalogService.books(
      { sort: "newest", pageSize: 8, category: NEW_ARRIVAL_TABS[tab] },
      controller.signal
    );
    mount(grid, bookCards(data));
  } catch (err) {
    if (!isAbort(err)) mount(grid, errorState(err));
  } finally {
    if (newArrivalsController === controller) grid.removeAttribute("aria-busy");
  }
}

function bindTabs() {
  const tabs = byId("new-tabs");
  tabs.addEventListener("click", (e) => {
    const tab = (e.target as Element).closest<HTMLElement>(".tab");
    if (!tab || tab.getAttribute("aria-pressed") === "true") return;
    tabs.querySelectorAll(".tab").forEach((t) => t.setAttribute("aria-pressed", String(t === tab)));
    void loadNewArrivals(tab.dataset.filter ?? "all");
  });
  onRetry(byId("new-grid"), () => void loadNewArrivals(currentTab));
}

/* ---------- Nhà sách gợi ý (điểm do quản trị đặt) ---------- */
async function loadBestsellers() {
  const grid = byId("best-grid");
  mount(grid, skeletonCards(4));
  try {
    const { data } = await catalogService.books({ sort: "bestseller", inStock: true, pageSize: 4 });
    mount(grid, bookCards(data));
  } catch (err) {
    mount(grid, errorState(err));
  }
}

/* ---------- Ba mức tình trạng ---------- */
async function loadConditions() {
  const grid = byId("cond-grid");
  try {
    const conditions = await catalogService.conditions();
    mount(
      grid,
      conditions.map(
        (c) => html`<article class="cond-card">
          ${conditionBadge(c)}${conditionMeter(c.id, c.level)}
          <h3>${c.label} (${c.shortLabel})</h3>
          <p>${c.description}</p>
          <ul>${c.highlights.map((h) => html`<li>${icon("check")}<span>${h}</span></li>`)}</ul>
        </article>`
      )
    );
  } catch (err) {
    mount(grid, errorState(err));
  }
}

/* ---------- Bản tin ---------- */
function bindNewsletter() {
  const form = byId<HTMLFormElement>("newsletter-form");
  const input = byId<HTMLInputElement>("nl-email");
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const parsed = subscribeSchema.safeParse({ email: input.value });
    if (!parsed.success) {
      toast("Email chưa đúng định dạng, ví dụ: ten@gmail.com", { type: "warn" });
      input.setAttribute("aria-invalid", "true");
      input.focus();
      return;
    }
    input.removeAttribute("aria-invalid");
    button.disabled = true;
    try {
      const result = await engagementApi.subscribe(parsed.data.email);
      input.value = "";
      if (result.alreadySubscribed) toast("Email này đã đăng ký nhận thư rồi.");
      else if (result.welcomeCouponCode)
        toast(html`Đã đăng ký. Mã giảm giá của bạn: <strong>${result.welcomeCouponCode}</strong>`, {
          duration: 6000
        });
      else toast("Đã đăng ký nhận thư sách mới.");
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Chưa đăng ký được. Kiểm tra kết nối mạng rồi thử lại.", {
        type: "warn"
      });
    } finally {
      button.disabled = false;
    }
  });
}

bindTabs();
bindNewsletter();
onRetry(byId("cat-grid"), () => void loadCategories());
onRetry(byId("best-grid"), () => void loadBestsellers());
onRetry(byId("cond-grid"), () => void loadConditions());

void Promise.all([loadShelf(), loadCategories(), loadNewArrivals("all"), loadBestsellers(), loadConditions()]);
