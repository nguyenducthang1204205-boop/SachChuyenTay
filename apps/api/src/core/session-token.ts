import { createHash, randomBytes } from "node:crypto";

/**
 * Token phiên đăng nhập (dùng chung cho quản trị viên và khách hàng).
 * Cookie giữ token gốc; DB chỉ lưu SHA-256 của nó → lộ DB cũng không dùng lại được phiên.
 */
export const newSessionToken = () => randomBytes(32).toString("base64url");

export const hashSessionToken = (token: string) => createHash("sha256").update(token).digest("hex");
