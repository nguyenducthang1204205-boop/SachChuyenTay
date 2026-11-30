import { shippingSettingsSchema } from "@sct/shared";
import { Router } from "express";
import { parseInput } from "../../core/http/validation.js";
import { currentAdmin } from "../auth/auth.routes.js";
import type { SettingsService } from "./settings.service.js";

/** Công khai: giao diện cửa hàng cần phí giao hàng để hiển thị (giỏ trượt, thanh thông báo, trang sách). */
export function settingsRoutes(service: SettingsService): Router {
  const router = Router();
  router.get("/settings/shipping", async (_req, res) => {
    res.set("Cache-Control", "public, max-age=60").json(await service.shipping());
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
  return router;
}
