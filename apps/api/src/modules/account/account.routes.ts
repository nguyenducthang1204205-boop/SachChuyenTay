import { customerLoginSchema, registerSchema, updateProfileSchema, type Customer } from "@sct/shared";
import { Router, type CookieOptions, type RequestHandler, type Response } from "express";
import { readCookie } from "../../core/http/cookies.js";
import { parseInput } from "../../core/http/validation.js";
import type { AccountService, CustomerSession } from "./account.service.js";

export const CUSTOMER_COOKIE = "sct_session";

/** HttpOnly (JS không đọc được) + SameSite=Strict (chống CSRF) — giống cookie quản trị nhưng tên riêng. */
const cookieOptions = (secure: boolean): CookieOptions => ({
  httpOnly: true,
  sameSite: "strict",
  secure,
  path: "/api"
});

/** Khách đã đăng nhập (do requireCustomer gắn vào). */
export const currentCustomer = (res: Response) => res.locals.customer as Customer;

/** Middleware bắt buộc khách đăng nhập. */
export function requireCustomer(account: AccountService): RequestHandler {
  return async (req, res, next) => {
    res.locals.customer = await account.authenticate(readCookie(req, CUSTOMER_COOKIE));
    res.set("Cache-Control", "no-store");
    next();
  };
}

export function accountRoutes(account: AccountService, authLimiter: RequestHandler, secureCookie: boolean): Router {
  const router = Router();
  const userAgent = (ua: string | undefined) => ua?.slice(0, 300) ?? null;
  const sendSession = (res: Response, session: CustomerSession, status = 200) =>
    res
      .status(status)
      .cookie(CUSTOMER_COOKIE, session.token, { ...cookieOptions(secureCookie), expires: session.expiresAt })
      .set("Cache-Control", "no-store")
      .json(session.customer);

  router.post("/register", authLimiter, async (req, res) => {
    const body = parseInput(registerSchema, req.body, "body");
    sendSession(res, await account.register(body, userAgent(req.get("user-agent"))), 201);
  });

  router.post("/login", authLimiter, async (req, res) => {
    const { email, password } = parseInput(customerLoginSchema, req.body, "body");
    sendSession(res, await account.login(email, password, userAgent(req.get("user-agent"))));
  });

  router.post("/logout", async (req, res) => {
    await account.logout(readCookie(req, CUSTOMER_COOKIE));
    res.clearCookie(CUSTOMER_COOKIE, cookieOptions(secureCookie)).status(204).end();
  });

  router.get("/me", requireCustomer(account), (_req, res) => {
    res.json(currentCustomer(res));
  });

  router.patch("/me", requireCustomer(account), async (req, res) => {
    const body = parseInput(updateProfileSchema, req.body, "body");
    res.json(await account.updateProfile(currentCustomer(res).id, body));
  });

  return router;
}
