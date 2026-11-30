import { z } from "zod";
import { emailSchema, optionalText, personNameSchema, phoneSchema } from "./common.js";

/* ==========================================================================
   Tài khoản khách hàng (/api/v1/account/*)
   ========================================================================== */

export const passwordSchema = z
  .string("Vui lòng nhập mật khẩu")
  .min(8, "Mật khẩu cần ít nhất 8 ký tự")
  .max(128, "Mật khẩu quá dài (tối đa 128 ký tự)");

export const registerSchema = z.object({
  name: personNameSchema,
  email: emailSchema,
  phone: phoneSchema,
  password: passwordSchema
});
export type RegisterRequest = z.input<typeof registerSchema>;

export const customerLoginSchema = z.object({
  email: emailSchema,
  password: z.string("Vui lòng nhập mật khẩu").min(1, "Vui lòng nhập mật khẩu").max(200)
});
export type CustomerLoginRequest = z.input<typeof customerLoginSchema>;

/** Cập nhật hồ sơ: địa chỉ mặc định dùng để điền sẵn form thanh toán. */
export const updateProfileSchema = z.object({
  name: personNameSchema,
  phone: phoneSchema,
  address: optionalText(300)
});
export type UpdateProfileRequest = z.input<typeof updateProfileSchema>;

export interface Customer {
  id: number;
  email: string;
  name: string;
  phone: string;
  address: string | null;
}
