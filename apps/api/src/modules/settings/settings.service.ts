import {
  DEFAULT_SHIPPING,
  DEFAULT_STORE,
  shippingSettingsSchema,
  storeSettingsSchema,
  type ShippingSettings,
  type StoreSettings
} from "@sct/shared";
import type { Logger } from "../../core/logger.js";
import type { MediaService } from "../media/media.service.js";
import type { SettingsRepository } from "./settings.repository.js";

const SHIPPING_KEY = "shipping";
const STORE_KEY = "store";

/** Cài đặt cửa hàng do quản trị chỉnh. Chưa chỉnh (hoặc dữ liệu hỏng) → dùng mặc định trong code. */
export class SettingsService {
  constructor(
    private readonly repo: SettingsRepository,
    private readonly media: MediaService,
    private readonly logger: Logger
  ) {}

  /** Phí giao hàng hiện hành — server dùng để tính tiền khi báo giá và đặt đơn. */
  async shipping(): Promise<ShippingSettings> {
    const parsed = shippingSettingsSchema.safeParse(await this.repo.get(SHIPPING_KEY));
    return parsed.success ? parsed.data : DEFAULT_SHIPPING;
  }

  async updateShipping(input: ShippingSettings, adminId: number): Promise<ShippingSettings> {
    await this.repo.set(SHIPPING_KEY, input, new Date());
    this.logger.info({ ...input, adminId }, "Shipping settings updated");
    return this.shipping();
  }

  /** Thông tin cửa hàng (tên, liên hệ, logo, màu). Thiếu trường nào (bản lưu cũ) thì lấy mặc định cho trường đó. */
  async store(): Promise<StoreSettings> {
    const saved = await this.repo.get(STORE_KEY);
    const parsed = storeSettingsSchema.safeParse({ ...DEFAULT_STORE, ...(saved as object | undefined) });
    return parsed.success ? parsed.data : DEFAULT_STORE;
  }

  async updateStore(input: StoreSettings, adminId: number): Promise<StoreSettings> {
    const previous = await this.store();
    await this.repo.set(STORE_KEY, input, new Date());
    if (previous.logoUrl !== input.logoUrl) await this.media.discardBrandImage(previous.logoUrl);
    this.logger.info({ adminId }, "Store settings updated");
    return this.store();
  }
}
