import { z } from "zod";

/* ==========================================================================
   Thông tin cửa hàng (thương hiệu): tên, liên hệ, logo, màu chủ đạo.
   Quản trị chỉnh ở Admin → Cài đặt (PUT /admin/settings/store); cửa hàng đọc qua GET /settings/store.
   Nhờ vậy ai dùng lại mã nguồn cũng đổi được thương hiệu mà không phải sửa code.
   ========================================================================== */

/** Đường dẫn công khai của logo do hệ thống lưu (cùng domain với web). */
export const BRAND_IMAGE_PATH_PREFIX = "/images/brand/";
/** Logo: cạnh dài tối đa (px) và dung lượng tối đa sau khi nén trên trình duyệt. */
export const BRAND_IMAGE_MAX_DIMENSION = 512;
export const BRAND_IMAGE_MAX_BYTES = 512 * 1024;

const hexColor = (label: string) =>
  z
    .string(`Vui lòng chọn ${label}`)
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, `${label[0]!.toUpperCase()}${label.slice(1)} phải có dạng #RRGGBB`)
    .transform((v) => v.toLowerCase());

const optionalText = (max: number, label: string) => z.string().trim().max(max, `${label} tối đa ${max} ký tự`);

export const storeSettingsSchema = z.object({
  name: z
    .string("Vui lòng nhập tên cửa hàng")
    .trim()
    .min(2, "Tên cửa hàng cần ít nhất 2 ký tự")
    .max(60, "Tên cửa hàng tối đa 60 ký tự"),
  /** Dòng chữ nhỏ dưới tên ở header, ví dụ "Nhà sách cũ". */
  tagline: optionalText(40, "Khẩu hiệu"),
  /** Một câu giới thiệu: dùng cho footer và mô tả khi chia sẻ trang. */
  description: optionalText(200, "Phần giới thiệu"),
  hotline: optionalText(20, "Số điện thoại").regex(/^[0-9 +().-]*$/, "Số điện thoại chỉ gồm chữ số và dấu cách"),
  email: z.union([z.literal(""), z.email("Email chưa đúng định dạng")]),
  address: optionalText(200, "Địa chỉ"),
  /** Giờ mở cửa / giờ trả lời điện thoại, hiện ở footer. */
  hours: optionalText(80, "Giờ làm việc"),
  /** Logo đã tải lên (/images/brand/…); trống → logo mặc định của mã nguồn. */
  logoUrl: z.union([
    z.literal(""),
    z.string().regex(/^\/images\/brand\/[A-Za-z0-9/_.-]+$/, "Đường dẫn logo không hợp lệ")
  ]),
  primaryColor: hexColor("màu chủ đạo"),
  accentColor: hexColor("màu nhấn")
});

export type StoreSettings = z.output<typeof storeSettingsSchema>;
export type StoreSettingsInput = z.input<typeof storeSettingsSchema>;

/** Giá trị khi quản trị chưa chỉnh gì — cũng là thương hiệu mẫu đi kèm mã nguồn. */
export const DEFAULT_STORE: StoreSettings = {
  name: "Sách Chuyền Tay",
  tagline: "Nhà sách cũ",
  description: "Nhà sách cũ trực tuyến. Mỗi cuốn đều được kiểm tra và ghi rõ tình trạng trước khi lên kệ.",
  hotline: "0909 123 456",
  email: "xinchao@sachchuyentay.vn",
  address: "123 Nguyễn Văn Cừ, Quận 5, TP. Hồ Chí Minh",
  hours: "8:00 – 21:00, Thứ 2 – Chủ nhật",
  logoUrl: "",
  primaryColor: "#2f5d50",
  accentColor: "#d9a21b"
};
