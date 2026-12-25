import { shippingSettingsSchema, storeSettingsSchema } from "@sct/shared";
import { Router } from "express";
import { parseInput } from "../../core/http/validation.js";
import { currentAdmin } from "../auth/auth.routes.js";
import type { SettingsService } from "./settings.service.js";

/**
 * Công khai: giao diện cửa hàng cần phí giao hàng (giỏ trượt, thanh thông báo, trang sách)
 * và thông tin cửa hàng (tên, liên hệ, logo, màu) để hiển thị.
 */
export function settingsRoutes(service: SettingsService): Router {
  const router = Router();
  router.get("/settings/shipping", async (_req, res) => {
    res.set("Cache-Control", "public, max-age=60").json(await service.shipping());
  });
  // no-cache: trình duyệt luôn hỏi lại (ETag → 304 khi không đổi), để tên/màu mới lưu hiện ngay ở lần tải trang kế.
  router.get("/settings/store", async (_req, res) => {
    res.set("Cache-Control", "public, no-cache").json(await service.store());
  });
  return router;
}

export function settingsAdminRoutes(service: SettingsService): Router {
  const router = Router();
  router.get("/settings/shipping", async (_req, res) => {
    res.set("Cache-Control", "no-store").json(await service.shipping());
  });
  router.put("/settings/shipping", async (req, res) => {
    const input = parseInput(shippingSettingsSchema, req.body, "body");
    res.json(await service.updateShipping(input, currentAdmin(res).id));
  });
  router.get("/settings/store", async (_req, res) => {
    res.set("Cache-Control", "no-store").json(await service.store());
  });
  router.put("/settings/store", async (req, res) => {
    const input = parseInput(storeSettingsSchema, req.body, "body");
    res.json(await service.updateStore(input, currentAdmin(res).id));
  });
  return router;
}
