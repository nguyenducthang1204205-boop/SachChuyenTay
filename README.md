# Sách Chuyền Tay

Nền tảng mua bán sách cũ mã nguồn mở (giấy phép [MIT](LICENSE)): **web storefront** (Vite + TypeScript) và **REST API** (Express 5 + Drizzle ORM + SQLite), tổ chức thành monorepo. Chạy thật trên **Cloudflare**: Workers + D1 (CSDL) + R2 (ảnh).

"Sách Chuyền Tay" chỉ là thương hiệu mẫu: tên, logo, màu, thông tin liên hệ đều đổi được trong trang quản trị, không cần sửa code (xem [Dùng cho cửa hàng của bạn](#dùng-cho-cửa-hàng-của-bạn)).

```
apps/
  web/        @sct/web    — giao diện người dùng (multi-page, không framework)
  api/        @sct/api    — REST API /api/v1
packages/
  shared/     @sct/shared — hợp đồng dùng chung: schema Zod, kiểu dữ liệu, quy tắc tính tiền
docs/ARCHITECTURE.md      — kiến trúc, quy ước, hướng dẫn mở rộng
```

## Yêu cầu

- Node.js ≥ 22.12 (khuyến nghị 24, xem `.nvmrc`)
- Không cần cài CSDL khi dev: API dùng **SQLite** (libsql) lưu ở `apps/api/.data/sct.db` — cùng lược đồ & SQL với Cloudflare D1.

## Chạy dự án

```bash
npm install
npm run dev          # API :4000 + Web :5173 (Vite proxy /api → API)
```

Mở http://localhost:5173. Lần chạy đầu API tự chạy migration và seed 24 đầu sách mẫu.

**Trang quản trị:** http://localhost:5173/admin.html — tài khoản dev mặc định `admin@sachchuyentay.vn` / `admin12345`.
Quản lý sách (thêm / sửa / ẩn / xoá, xem trước bìa), thể loại, đơn hàng (đổi trạng thái, huỷ đơn tự hoàn kho), yêu cầu thu mua và dashboard.
Production: đặt `ADMIN_EMAIL` + `ADMIN_PASSWORD` để tạo tài khoản đầu tiên.

| Lệnh                             | Việc                                                                           |
| -------------------------------- | ------------------------------------------------------------------------------ |
| `npm run dev`                    | Chạy cả web và api ở chế độ dev (hot reload)                                   |
| `npm run check`                  | Lint + typecheck + test toàn bộ (giống CI)                                     |
| `npm test`                       | Test (shared: unit, api: integration trên SQLite in-memory)                    |
| `npm run build`                  | Build production (`apps/api/dist`, `apps/web/dist`)                            |
| `npm run db:generate`            | Sinh migration SQL sau khi sửa `apps/api/src/db/schema.ts`                     |
| `npm run db:migrate` / `db:seed` | Chạy migration / seed dữ liệu mẫu                                              |
| `npm run db:reset -w @sct/api`   | Xoá sạch và seed lại DB dev                                                    |
| `docker compose up --build`      | Chạy bằng Node trong Docker: API (SQLite) + Nginx (http://localhost:8080)      |
| `npm run cf:dev`                 | Chạy bản Cloudflare trên máy: Worker + D1 + R2 giả lập (http://localhost:8788) |
| `npm run cf:setup`               | Triển khai lần đầu lên Cloudflare (xem mục bên dưới)                           |
| `npm run cf:deploy`              | Migration D1 + build web + deploy Worker (các lần sau)                         |

Cấu hình qua biến môi trường — xem [apps/api/.env.example](apps/api/.env.example) và [apps/web/.env.example](apps/web/.env.example). API kiểm tra cấu hình lúc khởi động và dừng ngay nếu sai.

## Dùng cho cửa hàng của bạn

1. **Fork / clone** repo, chạy thử theo mục [Chạy dự án](#chạy-dự-án).
2. **Thương hiệu** — đăng nhập trang quản trị → **Cài đặt → Thông tin cửa hàng**:
   - tên cửa hàng, khẩu hiệu, giới thiệu, số điện thoại, email, địa chỉ, giờ làm việc (để trống mục nào thì mục đó không hiện);
   - logo (PNG/WEBP/JPEG, được nén ngay trên trình duyệt rồi lưu vào R2 / thư mục `.data/uploads`);
   - màu chủ đạo và màu nhấn — các sắc độ đậm/nhạt, nền, viền tự suy ra; trang cài đặt có xem trước và cảnh báo khi chữ khó đọc.

   Lưu xong, cửa hàng đổi theo ở lần tải trang kế tiếp.

3. **Địa chỉ site** — sửa `vars.SITE_URL` (và `VNPAY_RETURN_URL` nếu dùng VNPay) trong `wrangler.jsonc`. Đây là nguồn duy nhất: API dùng cho `/sitemap.xml`, `/robots.txt`; Vite đọc lúc build cho thẻ canonical / Open Graph (ghi đè bằng biến môi trường `VITE_SITE_URL` nếu cần).
4. **Triển khai** — làm theo mục [Triển khai lên Cloudflare](#triển-khai-lên-cloudflare): `npm run cf:setup` tự tạo D1/R2 trong tài khoản của bạn và ghi `database_id` vào `wrangler.jsonc`.

Giới hạn cần biết:

- Tiêu đề và thẻ meta trong file HTML viết sẵn tên mặc định; trình duyệt (và Google, vốn chạy JavaScript) thấy tên mới, nhưng bản xem trước khi chia sẻ lên Facebook/Zalo vẫn đọc tên trong HTML. Muốn đổi hẳn, thay "Sách Chuyền Tay" trong `apps/web/*.html` và ảnh `apps/web/public/assets/img/og-image.png`.
- Logo mặc định và favicon nằm ở `apps/web/public/assets/img/logo.svg`.
- Nội dung trang (khẩu hiệu đầu trang chủ, câu hỏi thường gặp ở trang Bán sách…) viết cho một nhà sách cũ; sửa trực tiếp trong `apps/web/*.html`.

## Triển khai lên Cloudflare

Toàn bộ nằm trong Cloudflare — một Worker phục vụ web, API và ảnh trên cùng domain ([wrangler.jsonc](wrangler.jsonc)):

```
Trình duyệt ──► Cloudflare ──┬─ /api/*, /health/*, /images/* ──► Worker (Express, apps/api/src/worker) ──┬─► D1 (SQLite: sách, đơn hàng…)
                             │                                                                            └─► R2 (ảnh)
                             └─ còn lại ─────────────────────► file tĩnh apps/web/dist (/shop → shop.html)
```

**Lần đầu**

1. Đăng nhập Cloudflare: `npx wrangler login`.
2. `cp .env.production.example .env.production` rồi điền `ADMIN_EMAIL`, `ADMIN_PASSWORD` (≥ 12 ký tự); đặt `SEED_SAMPLE_DATA=true` nếu muốn có sẵn 24 sách mẫu. File này không được commit.
3. `npm run cf:setup` — tạo CSDL D1 (vùng châu Á – Thái Bình Dương) và ghi `database_id` vào `wrangler.jsonc`, chạy migration, nạp dữ liệu nền + tài khoản quản trị, tạo bucket R2 `sach-chuyen-tay-media`, build và deploy. Commit `wrangler.jsonc` sau bước này. Chạy lại lệnh này bất cứ lúc nào cũng an toàn.

**Các lần sau:** `npm run cf:deploy` (tự chạy migration D1 mới rồi deploy) — hoặc workflow **Deploy** trên GitHub Actions ([.github/workflows/deploy.yml](.github/workflows/deploy.yml)).

**Chạy thử bản Cloudflare trên máy:** `npm run cf:dev` → http://localhost:8788 (D1 và R2 giả lập trong `.wrangler/state`, tài khoản dev mặc định).

**Lưu ý**

- **Gói Workers Free giới hạn 10 ms CPU mỗi request.** Đăng ký / đăng nhập (khách và quản trị) băm mật khẩu bằng scrypt (~40 ms CPU), nên có thể bị Cloudflare từ chối (lỗi 1102). Các trang khác thường nằm trong giới hạn. Dùng gói Workers Paid (5 USD/tháng, 30 giây CPU) cho production.
- D1 gói miễn phí: 5 GB, 5 triệu lượt đọc dòng và 100.000 lượt ghi dòng mỗi ngày. R2 gói miễn phí: 10 GB, 1 triệu lượt ghi, 10 triệu lượt đọc mỗi tháng, không tính phí băng thông.
- Sao lưu D1: Cloudflare tự giữ lịch sử 30 ngày (Time Travel) — khôi phục bằng `npx wrangler d1 time-travel restore DB --timestamp=…`; xuất file: `npx wrangler d1 export DB --remote --output=backup.sql`.
- Xem/sửa dữ liệu trực tiếp: `npx wrangler d1 execute DB --remote --command "select count(*) from orders"`, hoặc Dashboard → D1.
- Rate limit dùng binding Cloudflare (ngưỡng đặt trong `wrangler.jsonc` → `ratelimits`), đếm gần đúng theo từng vùng.
- Ảnh bìa được cache ở edge khi dùng tên miền riêng (Cache API không hoạt động trên `*.workers.dev`).
- Log xem ở Cloudflare Dashboard → Workers → `sachchuyentay` → Logs (đã bật `observability`).
- Gắn tên miền riêng: Dashboard → Worker → Settings → Domains & Routes.

## Chuyển khoản VietQR

Khách chọn **Chuyển khoản ngân hàng (VietQR)** → đơn được tạo (giữ sách) và trang Tài khoản hiện mã QR đã điền sẵn số tài khoản, số tiền và nội dung = mã đơn bỏ dấu "-" (ví dụ `SCT261201ABC234`). Quét bằng app ngân hàng nào cũng được, tiền về thẳng tài khoản của cửa hàng, không mất phí.

1. Cấu hình (thiếu một trong ba biến đầu thì không có lựa chọn chuyển khoản):
   - `BANK_BIN`: mã 6 số NAPAS của ngân hàng (Vietcombank 970436, VietinBank 970415, BIDV 970418, Agribank 970405, Techcombank 970407, MB 970422, ACB 970416, VPBank 970432, TPBank 970423, Sacombank 970403).
   - `BANK_ACCOUNT_NO`, `BANK_ACCOUNT_NAME` (tự đổi thành IN HOA không dấu), `BANK_NAME` (tên hiển thị).
   - Dev: thêm vào `apps/api/.env`. Cloudflare: `npx wrangler secret put BANK_BIN` (và ba biến còn lại) — dùng secret để số tài khoản không nằm trong repo.
2. Thấy tiền về: Admin → Đơn hàng → mở đơn (tìm được bằng chính nội dung chuyển khoản) → **Đã nhận tiền**. Đơn chuyển sang "Đã thanh toán"; xác nhận đơn và giao như thường.
3. Đơn chuyển khoản chưa trả tiền **không** tự huỷ; khách tự huỷ được khi đơn còn chờ xác nhận, quản trị huỷ được bất cứ lúc nào (sách trả về kệ).

Mã QR do server tạo theo chuẩn EMVCo/NAPAS (`modules/payment/vietqr.ts`) và trình duyệt vẽ bằng `qrcode-generator` — không gửi thông tin đơn cho dịch vụ bên ngoài.

## Thanh toán VNPay

1. Đăng ký tài khoản sandbox tại https://sandbox.vnpayment.vn/devreg/ để nhận `vnp_TmnCode` và `vnp_HashSecret`.
2. Dev: thêm vào `apps/api/.env` — `VNPAY_TMN_CODE`, `VNPAY_HASH_SECRET` (mặc định `VNPAY_RETURN_URL=http://localhost:5173/payment-result.html`). Thiếu hai biến này thì chỉ có COD.
3. Cloudflare: `npx wrangler secret put VNPAY_TMN_CODE`, `npx wrangler secret put VNPAY_HASH_SECRET`, và đặt `VNPAY_RETURN_URL` = `https://<domain>/payment-result` trong `vars` của `wrangler.jsonc` (site thật đã cấu hình sẵn). Cổng sandbox: `https://sandbox.vnpaytest.vn/paymentv2/vpcpay.html` (mặc định).
4. Khai báo **IPN URL** `https://<domain>/api/v1/payments/vnpay/ipn` trong trang quản lý merchant của VNPay. Ở localhost VNPay không gọi được IPN — trang kết quả (Return URL) cũng ghi nhận kết quả sau khi kiểm chữ ký, nên dev vẫn chạy đủ luồng.
5. Thẻ test sandbox: ngân hàng NCB, số thẻ `9704198526191432198`, tên `NGUYEN VAN A`, ngày phát hành `07/15`, OTP `123456`.

Mỗi lần bấm thanh toán là một dòng trong bảng `payments` (mã `vnp_TxnRef` riêng), nên khách thanh toán lại được khi lần trước thất bại. Kết quả chỉ được ghi khi chữ ký HMAC-SHA512 hợp lệ và số tiền khớp; ghi đúng một lần dù VNPay gửi IPN nhiều lần. Đơn COD tự chuyển "đã thanh toán" khi quản trị đánh dấu giao xong. Đơn VNPay bỏ dở (quá `VNPAY_EXPIRE_MINUTES` + 15 phút kể từ lần bấm thanh toán gần nhất) được tự huỷ và trả sách về kệ — mỗi 5 phút khi chạy Node, mỗi 10 phút bằng Cron Trigger trên Cloudflare.

## Ảnh

- **Ảnh bìa** — trong form sách (admin) bấm **Tải ảnh lên**: trình duyệt nén về WEBP (cạnh dài ≤ 1200px, ≤ 2 MB), gửi lên `POST /api/v1/admin/uploads/cover`, rồi điền URL `/images/covers/…` vào ô ảnh bìa. Vẫn có thể dán URL `https://` bên ngoài. Thay ảnh hoặc xoá sách thì ảnh cũ được xoá khỏi kho lưu trữ.
- **Ảnh khách gửi** — trang Bán sách cho đính kèm tối đa 4 ảnh (nén ≤ 1600px, ≤ 450 KB/ảnh), gửi cùng yêu cầu thu mua. Chỉ quản trị xem được (`/api/v1/admin/media/…`). Lưu yêu cầu thất bại thì ảnh đã lưu bị xoá theo.
- **An toàn:** server nhận diện định dạng bằng nội dung file (magic bytes), chỉ nhận WEBP/JPEG/PNG (không SVG), tên file do server sinh (UUID).
- **Nơi lưu:** R2 trên Cloudflare; `apps/api/.data/uploads` khi chạy `npm run dev` (đổi bằng `UPLOADS_DIR`); volume `data` khi chạy Docker.

## API

Tiền tố `/api/v1`. Lỗi luôn trả về dạng [RFC 9457 Problem Details](https://www.rfc-editor.org/rfc/rfc9457) (`application/problem+json`) kèm `code` và `requestId`.

| Method | Endpoint                         | Mô tả                                                                                                                                                                                                                   |
| ------ | -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/books`                         | Danh sách sách. Query: `q` (không dấu), `category`, `condition` (csv), `ids`, `minPrice`, `maxPrice`, `inStock=1`, `sort` (`featured\|newest\|price-asc\|price-desc\|discount\|rating\|bestseller`), `page`, `pageSize` |
| GET    | `/books/:id`                     | Chi tiết sách                                                                                                                                                                                                           |
| GET    | `/books/:id/related?limit=4`     | Sách liên quan                                                                                                                                                                                                          |
| GET    | `/categories` · `/conditions`    | Thể loại / tình trạng kèm số đầu sách                                                                                                                                                                                   |
| POST   | `/cart/quote`                    | Báo giá giỏ: kiểm tra tồn kho, áp mã giảm giá, tính tổng                                                                                                                                                                |
| POST   | `/orders`                        | Đặt hàng — **bắt buộc đăng nhập** (cookie `sct_session`); header `Idempotency-Key` chống tạo trùng; đơn VNPay trả kèm `paymentUrl`                                                                                      |
| POST   | `/buyback-requests`              | Gửi yêu cầu thu mua sách cũ, kèm tối đa 4 ảnh (`photos`: data URL base64)                                                                                                                                               |
| POST   | `/newsletter/subscriptions`      | Đăng ký bản tin                                                                                                                                                                                                         |
| GET    | `/health/live` · `/health/ready` | Health check (ngoài tiền tố `/api/v1`)                                                                                                                                                                                  |
| GET    | `/images/covers/…`               | Ảnh bìa đã tải lên (ngoài tiền tố `/api/v1`, cache `immutable`)                                                                                                                                                         |

**Tài khoản khách** (`/api/v1/account/*`, cookie phiên HttpOnly `sct_session`): `POST /account/register|login|logout`, `GET|PATCH /account/me`, `GET /account/orders`, `GET /account/orders/:code`, `POST /account/orders/:code/cancel` (chỉ khi chờ xác nhận và chưa thanh toán), `POST /account/orders/:code/payment` (tạo lần thanh toán VNPay mới).

**Cài đặt**: `GET /settings/shipping` (phí giao hàng hiện hành), `GET /settings/store` (tên, liên hệ, logo, màu của cửa hàng) — quản trị chỉnh ở Admin → Cài đặt. Ở gốc site: `GET /sitemap.xml`, `GET /robots.txt`.

**Thanh toán**: `GET /payments/methods`, `GET /payments/vnpay/ipn` (VNPay gọi server→server), `GET /payments/vnpay/return` (trang `payment-result.html` gửi lại query VNPay để server kiểm chữ ký).

**API quản trị** (`/api/v1/admin/*`, yêu cầu đăng nhập — cookie phiên HttpOnly): `POST /admin/auth/login|logout`, `GET /admin/auth/me`, `GET /admin/dashboard`, CRUD `/admin/books` và `/admin/categories`, `GET /admin/orders`, `PATCH /admin/orders/:id/status`, `POST /admin/orders/:id/confirm-payment` (đã nhận tiền chuyển khoản), `GET|PUT /admin/settings/shipping` (phí giao hàng), `GET|PUT /admin/settings/store` (thông tin cửa hàng), `POST /admin/uploads/logo`, `GET /admin/buyback-requests`, `PATCH /admin/buyback-requests/:id/status`, `POST /admin/uploads/cover` (body là file ảnh, `Content-Type: image/webp|jpeg|png`), `GET /admin/media/<key>`.

Mã giảm giá mẫu: `CHUYENTAY10` (10%), `DOCXANH` (15%).
