import { DEFAULT_SHIPPING, shippingSettingsSchema, type ShippingSettings } from "@sct/shared";
import type { Logger } from "../../core/logger.js";
import type { SettingsRepository } from "./settings.repository.js";

const SHIPPING_KEY = "shipping";

/** Cài đặt cửa hàng do quản trị chỉnh. Chưa chỉnh (hoặc dữ liệu hỏng) → dùng mặc định trong code. */
export class SettingsService {
  constructor(
    private readonly repo: SettingsRepository,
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
}
