/**
 * Mở/đóng lớp phủ (menu di động, giỏ trượt, bộ lọc di động): khoá cuộn trang, giữ phím Tab bên trong lớp phủ
 * (WCAG 2.4.3, 2.1.2), Esc để đóng, và trả focus về phần tử đã mở nó.
 *
 * Lớp phủ đóng có `visibility: hidden` trong CSS nên tự ra khỏi cây trợ năng — không cần aria-hidden.
 * Khi mở, focus vào phần tử có `data-autofocus` (thường là nút Đóng), không có thì phần tử đầu tiên.
 */

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

let current: { el: HTMLElement; trigger: HTMLElement | null } | null = null;

const isVisible = (el: HTMLElement) => el.getClientRects().length > 0;

function visibleFocusables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(isVisible);
}

function onKeydown(e: KeyboardEvent) {
  if (!current) return;
  if (e.key === "Escape") return closeOverlay(current.el);
  if (e.key !== "Tab") return;

  const items = visibleFocusables(current.el);
  if (!items.length) return;
  const first = items[0]!;
  const last = items[items.length - 1]!;
  const active = document.activeElement as HTMLElement | null;
  const outside = !current.el.contains(active);
  if (e.shiftKey && (active === first || outside)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && (active === last || outside)) {
    e.preventDefault();
    first.focus();
  }
}
document.addEventListener("keydown", onKeydown);

export function openOverlay(el: HTMLElement | null, trigger?: HTMLElement | null): void {
  if (!el) return;
  if (current) closeOverlay(current.el);
  current = { el, trigger: trigger ?? (document.activeElement as HTMLElement | null) };
  if (current.trigger?.hasAttribute("aria-expanded")) current.trigger.setAttribute("aria-expanded", "true");
  el.classList.add("is-open");
  document.body.style.overflow = "hidden";

  const preferred = el.querySelector<HTMLElement>("[data-autofocus]");
  const target = preferred && isVisible(preferred) ? preferred : visibleFocusables(el)[0];
  if (target) setTimeout(() => target.focus(), 50);
}

export function closeOverlay(el: HTMLElement | null): void {
  if (!el?.classList.contains("is-open")) return;
  el.classList.remove("is-open");
  document.body.style.overflow = "";
  if (current?.el !== el) return;
  const { trigger } = current;
  current = null;
  if (trigger?.hasAttribute("aria-expanded")) trigger.setAttribute("aria-expanded", "false");
  trigger?.focus();
}
