import { DEFAULT_STORE, storeSettingsSchema, type StoreSettings } from "@sct/shared";
import { settingsApi } from "../api/endpoints.js";
import { Observable } from "../lib/observable.js";
import { readJson, writeJson } from "../lib/storage.js";

const KEY = "sct_store_v1";

const isStore = (v: unknown): v is StoreSettings => storeSettingsSchema.safeParse(v).success;

/**
 * Thông tin cửa hàng do quản trị đặt (tên, liên hệ, logo, màu). Giống phí giao hàng: dùng bản lần trước trong
 * localStorage để trang hiện đúng ngay, rồi hỏi lại server; khác đi thì báo để giao diện cập nhật.
 */
class BrandStore extends Observable {
  private state: StoreSettings = readJson(KEY, DEFAULT_STORE, isStore);
  private loading: Promise<void> | null = null;

  get(): StoreSettings {
    return this.state;
  }

  /** Đặt ngay giá trị mới (trang quản trị vừa lưu) — không cần hỏi lại server. */
  set(next: StoreSettings): void {
    if (JSON.stringify(next) === JSON.stringify(this.state)) return;
    this.state = next;
    writeJson(KEY, next);
    this.notify();
  }

  load(): Promise<void> {
    this.loading ??= settingsApi
      .store()
      .then((next) => this.set(next))
      .catch(() => undefined); // mất mạng: giữ thông tin đã biết
    return this.loading;
  }
}

export const brandStore = new BrandStore();

/** Tiêu đề tab trình duyệt: "<phần riêng của trang> | <tên cửa hàng>". */
export const pageTitle = (part: string) => `${part} | ${brandStore.get().name}`;
