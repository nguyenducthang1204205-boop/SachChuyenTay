import { DEFAULT_SHIPPING, type ShippingSettings } from "@sct/shared";
import { settingsApi } from "../api/endpoints.js";
import { formatVnd } from "../lib/format.js";
import { Observable } from "../lib/observable.js";
import { readJson, writeJson } from "../lib/storage.js";

const KEY = "sct_shipping_v1";

const isShipping = (v: unknown): v is ShippingSettings =>
  !!v &&
  typeof (v as ShippingSettings).shippingFee === "number" &&
  ((v as ShippingSettings).freeShippingThreshold === null ||
    typeof (v as ShippingSettings).freeShippingThreshold === "number");

/**
 * Phí giao hàng quản trị đang đặt. Giữ bản lần trước trong localStorage để hiển thị ngay, rồi hỏi lại server
 * mỗi lần mở trang; khác đi thì báo cho giỏ trượt / thanh thông báo vẽ lại. Số chính thức luôn do server tính.
 */
class ShippingStore extends Observable {
  private state: ShippingSettings = readJson(KEY, DEFAULT_SHIPPING, isShipping);
  private loading: Promise<void> | null = null;

  get(): ShippingSettings {
    return this.state;
  }

  load(): Promise<void> {
    this.loading ??= settingsApi
      .shipping()
      .then((next) => {
        if (JSON.stringify(next) === JSON.stringify(this.state)) return;
        this.state = next;
        writeJson(KEY, next);
        this.notify();
      })
      .catch(() => undefined); // mất mạng: giữ số đã biết, server vẫn tính đúng khi đặt hàng
    return this.loading;
  }
}

export const shippingStore = new ShippingStore();

/** Câu mô tả chính sách giao hàng hiện hành, ví dụ "Miễn phí giao hàng cho đơn từ 300.000 ₫". */
export function shippingPolicyText(s: ShippingSettings = shippingStore.get()): string {
  if (s.shippingFee === 0) return "Miễn phí giao hàng cho mọi đơn";
  if (s.freeShippingThreshold === null) return `Phí giao hàng đồng giá ${formatVnd(s.shippingFee)}`;
  return `Miễn phí giao hàng cho đơn từ ${formatVnd(s.freeShippingThreshold)}`;
}

/** Câu chi tiết cho trang sách. */
export function shippingDetailText(s: ShippingSettings = shippingStore.get()): string {
  if (s.shippingFee === 0) return "Giao hàng toàn quốc 2–4 ngày, miễn phí cho mọi đơn.";
  if (s.freeShippingThreshold === null)
    return `Giao hàng toàn quốc 2–4 ngày, phí đồng giá ${formatVnd(s.shippingFee)}.`;
  return `Giao hàng toàn quốc 2–4 ngày. Miễn phí cho đơn từ ${formatVnd(s.freeShippingThreshold)}, còn lại phí đồng giá ${formatVnd(s.shippingFee)}.`;
}
