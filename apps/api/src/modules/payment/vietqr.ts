/**
 * VietQR — mã QR chuyển khoản liên ngân hàng (NAPAS 247) theo chuẩn EMVCo Merchant-Presented QR.
 * Quét bằng app của bất kỳ ngân hàng nào trong nước: app tự điền số tài khoản, số tiền và nội dung.
 * Module thuần (không I/O) để dễ kiểm thử. Tài liệu: https://vietqr.net (đặc tả NAPAS "QR Code chuyển nhanh").
 */

export interface BankAccountConfig {
  /** Mã BIN 6 số của ngân hàng do NAPAS cấp (ví dụ Vietcombank 970436, MB 970422). */
  bin: string;
  accountNo: string;
  /** Tên chủ tài khoản, IN HOA không dấu (giống tên in trên app ngân hàng). */
  accountName: string;
  /** Tên ngân hàng hiển thị cho khách (ví dụ "Vietcombank"). */
  bankName: string;
}

/** Một trường TLV: mã 2 ký tự + độ dài 2 chữ số + giá trị. */
function tlv(id: string, value: string): string {
  if (value.length > 99) throw new Error(`VietQR field ${id} is too long`);
  return `${id}${String(value.length).padStart(2, "0")}${value}`;
}

/** CRC-16/CCITT-FALSE (đa thức 0x1021, khởi tạo 0xFFFF) — trường 63 của EMVCo. */
export function crc16(input: string): string {
  let crc = 0xffff;
  for (const byte of new TextEncoder().encode(input)) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/** Chỉ giữ chữ, số và khoảng trắng (nội dung chuyển khoản không dấu) — app ngân hàng hay từ chối ký tự khác. */
export const asciiTransferText = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^A-Za-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Chuỗi VietQR "động" (có sẵn số tiền) chuyển vào một tài khoản.
 * @param amount số tiền VND (số nguyên dương)
 * @param content nội dung chuyển khoản (tối đa 25 ký tự để mọi ngân hàng hiển thị đủ)
 */
export function buildVietQrPayload(account: BankAccountConfig, amount: number, content: string): string {
  if (!Number.isInteger(amount) || amount <= 0) throw new Error("VietQR amount must be a positive integer");
  const beneficiary = tlv("00", account.bin) + tlv("01", account.accountNo);
  const merchantAccount =
    tlv("00", "A000000727") + // định danh NAPAS
    tlv("01", beneficiary) +
    tlv("02", "QRIBFTTA"); // chuyển nhanh tới số tài khoản
  const body =
    tlv("00", "01") + // phiên bản payload
    tlv("01", "12") + // QR động: dùng cho một giao dịch, có số tiền
    tlv("38", merchantAccount) +
    tlv("53", "704") + // VND
    tlv("54", String(amount)) +
    tlv("58", "VN") +
    tlv("62", tlv("08", asciiTransferText(content).slice(0, 25))) +
    "6304";
  return body + crc16(body);
}
