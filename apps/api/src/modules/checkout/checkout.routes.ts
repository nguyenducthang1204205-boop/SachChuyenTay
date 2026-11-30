import {
  cartQuoteRequestSchema,
  createOrderSchema,
  IDEMPOTENCY_HEADER,
  orderCodeParamSchema,
  type PaymentRedirect
} from "@sct/shared";
import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { parseInput } from "../../core/http/validation.js";
import { currentCustomer } from "../account/account.routes.js";
import type { CheckoutService } from "./checkout.service.js";

const idempotencyKeySchema = z
  .string()
  .trim()
  .min(8, "Idempotency-Key quá ngắn")
  .max(100, "Idempotency-Key quá dài")
  .regex(/^[A-Za-z0-9_-]+$/, "Idempotency-Key chỉ gồm chữ, số, - và _")
  .optional();

export function checkoutRoutes(
  checkout: CheckoutService,
  writeLimiter: RequestHandler,
  requireCustomer: RequestHandler
): Router {
  const router = Router();

  /** Báo giá giỏ hàng (POST vì body có danh sách sách; không thay đổi dữ liệu). Không cần đăng nhập. */
  router.post("/cart/quote", async (req, res) => {
    const body = parseInput(cartQuoteRequestSchema, req.body, "body");
    res.json(await checkout.quote(body));
  });

  /** Đặt hàng — bắt buộc đăng nhập; đơn gắn với tài khoản. */
  router.post("/orders", writeLimiter, requireCustomer, async (req, res) => {
    const body = parseInput(createOrderSchema, req.body, "body");
    const key = parseInput(idempotencyKeySchema, req.get(IDEMPOTENCY_HEADER), "headers");
    const { order, created } = await checkout.placeOrder(body, key, {
      customer: currentCustomer(res),
      clientIp: req.ip
    });
    // 201 = vừa tạo; 200 = request lặp lại với cùng Idempotency-Key, trả đơn đã tạo trước đó.
    res.status(created ? 201 : 200).json(order);
  });

  return router;
}

/** /account/orders/* — đơn hàng của khách đang đăng nhập (router đã gắn requireCustomer). */
export function customerOrderRoutes(checkout: CheckoutService, writeLimiter: RequestHandler): Router {
  const router = Router();

  router.get("/orders", async (_req, res) => {
    res.json({ data: await checkout.listCustomerOrders(currentCustomer(res).id) });
  });

  router.get("/orders/:code", async (req, res) => {
    const { code } = parseInput(orderCodeParamSchema, req.params, "params");
    res.json(await checkout.getCustomerOrder(currentCustomer(res).id, code));
  });

  router.post("/orders/:code/cancel", writeLimiter, async (req, res) => {
    const { code } = parseInput(orderCodeParamSchema, req.params, "params");
    res.json(await checkout.cancelCustomerOrder(currentCustomer(res).id, code));
  });

  /** Tạo lần thanh toán VNPay mới cho đơn còn chờ thanh toán. */
  router.post("/orders/:code/payment", writeLimiter, async (req, res) => {
    const { code } = parseInput(orderCodeParamSchema, req.params, "params");
    const body: PaymentRedirect = {
      paymentUrl: await checkout.payCustomerOrder(currentCustomer(res).id, code, req.ip)
    };
    res.json(body);
  });

  return router;
}
