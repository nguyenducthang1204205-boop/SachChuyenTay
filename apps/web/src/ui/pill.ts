import { html, type SafeHtml } from "../lib/html.js";

/** Nhãn trạng thái nhỏ có chấm màu (đơn hàng, thanh toán, thu mua) — dùng chung cho cửa hàng và trang quản trị. */
export type PillTone = "green" | "gold" | "blue" | "orange" | "red" | "muted";

export const pill = (label: string, tone: PillTone): SafeHtml => html`<span class="pill pill--${tone}">${label}</span>`;
