# Runbook triển khai Đợt 1 (backend + web)

> Mọi bước trên database, đúng thứ tự và cách khôi phục: xem [Các bước trên database](cac-buoc-database.md).

Dành cho người vận hành, không cần biết lập trình. Làm lần lượt từ trên xuống, xong bước nào đánh dấu bước đó.

Đợt 1 thay đổi: chống trả tiền trùng và khoá thanh toán giả, chống trùng buổi học / điểm danh / thông báo, dùng giờ Việt Nam, chuẩn hoá mã tham chiếu trong database (BE-15), seed an toàn.

---

## 0. Chọn nhánh

| Tình huống | Làm theo |
|---|---|
| Database **mới, còn trống** (cluster Atlas mới tạo) | **Nhánh A** (mục 3) |
| Database **đang có dữ liệu** cần giữ | **Nhánh B** (mục 4) |

Dữ liệu trên cluster cũ chỉ là dữ liệu thử, và cluster đó không còn tồn tại, nên dự kiến làm **Nhánh A**.

---

## 1. Chuẩn bị trước ngày triển khai

### 1.1 Database (Atlas)

- [ ] Tạo cluster, tạo **user database mới** với mật khẩu mạnh. Không dùng lại user cũ.
- [ ] Network Access: cho phép IP outbound của Render (trên Render: service → **Connect** → **Outbound**). Chỉ mở `0.0.0.0/0` nếu không lấy được IP, và khi đó bắt buộc mật khẩu mạnh.
- [ ] Chuỗi kết nối phải **có tên database** sau dấu `/`, ví dụ `...mongodb.net/truongthanh?retryWrites=true&w=majority`. Thiếu tên thì dữ liệu rơi vào database `test`.
- [ ] Không gửi chuỗi kết nối qua chat. Chỉ dán thẳng vào Render và vào file `BE/.env` trên máy vận hành.

### 1.2 Render: lệnh build (bắt buộc kiểm tra)

Khi đặt `NODE_ENV=production`, lệnh `npm install` bỏ qua các gói chỉ dùng khi phát triển, trong đó có công cụ build. Khi đó build sẽ lỗi.

- [ ] **Build Command**: `npm ci --include=dev && npm run build`
- [ ] **Start Command**: `npm run start:prod`
- [ ] **Root Directory**: `BE`

### 1.3 Render: biến môi trường

| Biến | Giá trị | Ghi chú |
|---|---|---|
| `NODE_ENV` | `production` | **Bắt buộc.** Có biến này thì: tắt hẳn thanh toán giả, tắt trang tài liệu API, tắt tự tạo index, và bắt buộc có `FRONTEND_URL`. |
| `MONGODB_URI` | chuỗi kết nối mới | Xem mục 1.1. |
| `JWT_SECRET` | chuỗi ngẫu nhiên dài (≥ 32 ký tự) | Bắt buộc, thiếu thì đăng nhập lỗi. Đổi giá trị này thì mọi người phải đăng nhập lại. |
| `REFRESH_JWT_SECRET` | chuỗi ngẫu nhiên khác `JWT_SECRET` | Bắt buộc. |
| `FRONTEND_URL` | địa chỉ web trên Vercel, ví dụ `https://ten-web.vercel.app` | **Bắt buộc**: thiếu thì backend không khởi động. Nhiều địa chỉ thì ngăn cách bằng dấu phẩy. Địa chỉ **đầu tiên** là trang trả kết quả thanh toán trên web. |
| `BACKEND_URL` | địa chỉ backend trên Render, ví dụ `https://ten-be.onrender.com` | Không có `/` ở cuối. Sai biến này thì PayOS sẽ trả khách về `localhost`. |
| `PAYOS_CLIENT_ID` | lấy trên trang PayOS | |
| `PAYOS_API_KEY` | lấy trên trang PayOS | |
| `PAYOS_CHECKSUM_KEY` | lấy trên trang PayOS | Sai thì webhook bị từ chối (xem mục 1.5). |
| `MOBILE_PAYMENT_RETURN_URL` | bỏ trống | Mặc định là `giaoduc-truongthanh://payment-result`. Chỉ đặt khi app mobile đổi scheme. |
| `ENABLE_FAKE_PAYMENT` | `false` (hoặc xoá biến) | Khi `NODE_ENV=production` thì thanh toán giả luôn tắt, kể cả khi lỡ đặt `true`. |
| `MONGO_AUTO_INDEX` | **bỏ trống** | Không đặt `true` trên production. Index được tạo bằng lệnh ở mục 3/4. |
| `ATTENDANCE_NOTIFY_ON_MARK` | **bỏ trống** (tắt) | Giữ tắt cho tới khi app mobile mới ngừng tự gửi thông báo điểm danh từ máy (mục 6). |
| `SUBMISSION_FILES_DIR` | bỏ trống, hoặc đường dẫn ổ đĩa gắn thêm (ví dụ `/var/data/submissions`) | Thư mục lưu file bài nộp của học sinh (riêng tư, không phục vụ công khai). Mặc định là `storage/submissions` trong thư mục backend. Render không giữ ổ đĩa giữa các lần deploy, nên file sẽ mất nếu không gắn Persistent Disk (xem backlog STORAGE-01). |
| `EXPO_ACCESS_TOKEN` | bỏ trống, hoặc access token của dự án Expo | Chỉ cần khi bật "Enhanced Security for Push Notifications" trên Expo. Bỏ trống thì push vẫn gửi bình thường. Không dán giá trị vào chat hay commit. |
| `JWT_EXPIRES_IN`, `REFRESH_JWT_EXPIRES_IN` | bỏ trống | Mặc định 1 giờ và 7 ngày. |
| `TRUST_PROXY`, `THROTTLE_TTL_MS`, `THROTTLE_LIMIT`, `ENABLE_SWAGGER`, `PORT` | bỏ trống | Đã có mặc định phù hợp với Render. |

Không đặt các biến `SEED_*` cố định trên Render. Chúng chỉ dùng một lần khi chạy lệnh ở mục 3.

### 1.4 Vercel (web)

- [ ] `NEXT_PUBLIC_API_URL` = đúng giá trị `BACKEND_URL`.
- [ ] `NEXT_PUBLIC_ENABLE_QUICK_LOGIN` **không** được là `true`.
- [ ] **Xoá** mọi biến `NEXT_PUBLIC_QUICK_LOGIN_*_EMAIL` / `*_PASSWORD`. Biến có tiền tố `NEXT_PUBLIC_` được đóng thẳng vào mã web, ai mở trình duyệt cũng đọc được.

### 1.5 PayOS

- [ ] Trên trang quản lý PayOS → kênh thanh toán → khai **Webhook URL**: `<BACKEND_URL>/payments/payos/webhook`
- [ ] Lưu webhook **thành công** nghĩa là backend đang chạy và `PAYOS_CHECKSUM_KEY` đúng. Nếu PayOS báo lỗi thì kiểm tra lại 2 điều này. Vì vậy hãy làm bước này **sau** khi deploy backend.
- [ ] Không cần khai Return URL: backend tự gửi `<BACKEND_URL>/payments/payos/return` cho mỗi giao dịch.

---

## 2. Chỗ chạy lệnh

Mọi lệnh `npm run ...` trong runbook chạy trong thư mục `BE`, theo một trong hai cách:

- **Cách 1: Render Shell** (nếu gói Render có Shell). Biến môi trường và bản build có sẵn, gõ lệnh trực tiếp. Không lưu được báo cáo về máy.
- **Cách 2: máy vận hành.** Lấy đúng mã nguồn đã deploy, chạy `npm ci && npm run build`. Tạo file `BE/.env` chỉ cần dòng `MONGODB_URI=...` (thư mục báo cáo `BE/reports` không bị đưa lên git). **Nhánh B bắt buộc dùng cách này** để giữ báo cáo.

Biến chỉ dùng cho một lệnh:
- Render Shell (bash): `SEED_ADMIN_EMAIL=quantri@ten-mien.vn npm run seed:admin -- --confirm <tên db>`
- Máy Windows (PowerShell): `$env:SEED_ADMIN_EMAIL="quantri@ten-mien.vn"; npm run seed:admin -- --confirm <tên db>`

**Lấy `<tên db>`:** chạy lệnh mà không có `--confirm`, lệnh sẽ dừng và in đúng tên database cần gõ. Mọi lệnh ghi dữ liệu đều đòi tên này, để tránh chạy nhầm database.

---

## 3. Nhánh A: database mới, còn trống

| # | Việc | Lệnh | Thành công khi |
|---|---|---|---|
| A1 | Hoàn tất mục 1.1 → 1.4 | | |
| A2 | Deploy backend + web | Merge vào `main` (CD tự deploy), hoặc bấm Manual Deploy trên Render | Render báo **Live**, log không có lỗi đỏ |
| A3 | **Tạo index cho mọi bảng (bắt buộc)** | `npm run db:indexes -- --all` | Mọi dòng ✓, không có dòng ✖ |
| A4 | Kiểm tra lại index | `npm run db:indexes -- --check --all` | Mọi dòng đều `✓ ...: đủ index.` |
| A5 | Tạo tài khoản quản trị đầu tiên | `SEED_ADMIN_EMAIL=<email> npm run seed:admin -- --confirm <tên db>` | In `Đã tạo quản trị viên ...` và một mật khẩu 16 ký tự |
| A6 | Đăng nhập web bằng tài khoản ở A5 | | Hệ thống bắt đổi mật khẩu ngay lần đầu |
| A7 | Khai webhook PayOS (mục 1.5) | | PayOS lưu thành công |
| A8 | Quản trị viên tạo chi nhánh, giáo viên, học sinh, lớp trên web | | |
| A9 | Kiểm tra sau triển khai (mục 5), rồi **mới** mở cho người dùng | | |

**Vì sao A3 bắt buộc:** production đã tắt tự tạo index. Thiếu A3 thì database không có ràng buộc chống trùng nào: email người dùng, mã giao dịch thanh toán (`vnpTxnRef`), điểm danh (1 học sinh/1 buổi), buổi học (1 lớp/1 giờ), thông báo. Từ A2 tới A3 chưa được cho ai dùng hệ thống.

**Vì sao dùng lệnh A3 mà không bật `MONGO_AUTO_INDEX=true`:**
- Lệnh A3 báo rõ từng bảng thành công hay lỗi, và dừng với mã lỗi nếu có vấn đề.
- Còn tự tạo index thì lỗi chỉ nằm lẫn trong log, tự chạy lại mỗi lần khởi động, và phải nhớ tắt sau đó.

**Xem index trên Atlas (tuỳ chọn):** Data Explorer → chọn database → chọn bảng → tab **Indexes**. Các index quan trọng cần thấy:

| Bảng | Index | Thuộc tính |
|---|---|---|
| `users` | `email_1` | UNIQUE |
| `payments` | `vnpTxnRef_1` | UNIQUE, SPARSE |
| `attendances` | `uniq_session_student` | UNIQUE |
| `sessions` | `uniq_active_regular_session_slot` | UNIQUE, PARTIAL |
| `notifications` | `uniq_user_dedupe_key` | UNIQUE, PARTIAL |

**Lưu ý về A5:**
- Mật khẩu chỉ in **một lần**. Lưu ngay vào trình quản lý mật khẩu, không gửi qua chat.
- Chạy lại A5 khi database đã có quản trị viên thì lệnh không tạo thêm. Nếu muốn tự đặt mật khẩu: thêm biến `SEED_ADMIN_PASSWORD` (ít nhất 8 ký tự, không nhận `123456`).
- Không chạy `npm run seed` / `npm run seed:fresh` trên production: hai lệnh này tạo dữ liệu demo và sẽ tự từ chối khi `NODE_ENV=production`.

**Không cần** chạy `db:normalize-refs` và `attendance:dedupe` ở nhánh A: database trống thì không có dữ liệu cũ để sửa.

---

## 4. Nhánh B: database đang có dữ liệu

Làm vào giờ ít người dùng (ví dụ buổi tối) và báo trước thời gian bảo trì. Từ B3 tới B5 nên xong trong vài phút.

### Trước ngày triển khai

| # | Việc | Lệnh | Thành công khi |
|---|---|---|---|
| B0 | Chạy thử trên **bản sao** (staging/snapshot khôi phục ra cluster khác) | `npm run db:normalize-refs`, rồi `npm run attendance:dedupe` | Có báo cáo trong `BE/reports`; người dùng đã đọc và không có gì bất thường |

### Ngày triển khai

| # | Việc | Lệnh | Thành công khi |
|---|---|---|---|
| B1 | **Snapshot** database | Atlas → cluster → Backup → **Take Snapshot Now**. Gói miễn phí/shared không có snapshot: dùng `mongodump --uri "<MONGODB_URI>" --out <thư mục>` | Snapshot ở trạng thái Completed, hoặc thư mục dump có dữ liệu |
| B2 | Deploy backend + web (như A2) | | Render **Live** |
| B3 | **Ngay sau deploy:** đổi mã tham chiếu dạng chuỗi sang dạng chuẩn, cho mọi bảng | `npm run db:normalize-refs -- --apply --confirm <tên db>` | In `Bản ghi đổi được: N`, không báo lỗi |
| B4 | **Ngay sau B3:** bổ sung khoá ngày/giờ cho buổi học cũ | `npm run attendance:dedupe -- --apply --normalize-only --confirm <tên db>` | In `Đã đổi kiểu tham chiếu + bổ sung khoá...` |
| B5 | Chạy thử gộp trùng trên dữ liệu thật | `npm run attendance:dedupe` | Có file `BE/reports/attendance-dedupe-<thời gian>.md` |
| B6 | **Người dùng duyệt** báo cáo B5: số buổi trùng sẽ gộp, số điểm danh trùng sẽ xoá, danh sách lớp có nhiều buổi khác giờ trong một ngày | | Người dùng đồng ý bằng văn bản |
| B7 | Gộp trùng thật | `npm run attendance:dedupe -- --apply --confirm <tên db>` | In `Đã ghi. Bước tiếp theo: npm run db:indexes` |
| B8 | Tạo index | `npm run db:indexes -- --all` | Toàn ✓. Nếu có ✖ thì dừng lại và gửi log cho dev |
| B9 | Kiểm tra cuối | `npm run db:normalize-refs` (chạy thử), `npm run db:indexes -- --check --all` | Dòng `Bản ghi đổi được: 0` (dòng "chuỗi không hợp lệ" chỉ để tham khảo, gửi cho dev xem); index đủ |
| B10 | Khai webhook PayOS (mục 1.5), kiểm tra sau triển khai (mục 5) | | |

**Về hai lệnh chuẩn hoá (B3 và B4):**
- `db:normalize-refs` đổi mã tham chiếu cho **mọi** bảng.
- `attendance:dedupe --normalize-only` làm 2 việc: (a) đổi mã cho 3 bảng `sessions`, `attendances`, `notifications`, trùng với một phần của B3; (b) bổ sung khoá ngày/giờ theo giờ Việt Nam cho buổi học cũ. Việc (b) chỉ lệnh này làm được.
- Vì vậy chạy **B3 trước, B4 sau, không bỏ lệnh nào**. Đến B4 thì việc (a) không còn gì để đổi, chỉ còn chạy việc (b).
- Cả hai lệnh chỉ đổi kiểu và bổ sung trường, không xoá dữ liệu. Chạy lại nhiều lần vẫn an toàn.

**Vì sao B3 phải chạy ngay sau deploy:** code mới tìm theo mã chuẩn. Bản ghi cũ còn lưu mã dạng chuỗi sẽ "biến mất" khỏi màn hình (lớp, buổi học, điểm danh, doanh thu...) cho tới khi B3 chạy xong.

**Báo cáo trong `BE/reports`** chứa mã học sinh: chỉ gửi cho người duyệt, không đưa lên kênh chung.

---

## 5. Kiểm tra sau triển khai

- [ ] Web: đăng nhập quản trị viên, mở trang tổng quan không lỗi.
- [ ] Thanh toán giả: web **vẫn còn hiện** lựa chọn này (sẽ ẩn ở việc FE-01a). Chọn thử thì phải bị **báo lỗi**, và khoản phí **không** chuyển sang đã thanh toán.
- [ ] PayOS: lưu webhook thành công (mục 1.5). Nếu thử thanh toán thật bằng một khoản nhỏ, sau khi trả tiền thì khoản đó chuyển sang **đã thanh toán**.
- [ ] Mobile: giáo viên điểm danh một buổi thử. Điểm danh lại lần hai không sinh thêm bản ghi.
- [ ] Tạo hai buổi học thường cùng lớp, cùng ngày giờ: lần hai bị từ chối với thông báo "Lớp đã có buổi học thường vào đúng ngày giờ này".
- [ ] Log Render không có lỗi lặp lại. Việc quét điểm danh tự động chạy 15 phút một lần.

---

## 6. App mobile cũ và mới

| Kết hợp | Kết quả |
|---|---|
| App **mới** + backend **cũ** | Vẫn chạy: app có cầu nối tạm (`mobile/lib/api-compat.ts`). Nếu backend cũ từ chối trường mới (`platform` khi thanh toán, `startTime` khi điểm danh), app tự gửi lại mà không kèm trường đó. Nên deploy backend trước nhưng không bắt buộc. |
| App **cũ** + backend **mới**: điểm danh | Chạy được. App cũ không gửi giờ bắt đầu, nên backend tự chọn buổi học trong ngày. Có nhiều buổi thì chọn buổi gần nhất và đánh dấu cần xem lại. |
| App **cũ** + backend **mới**: thông báo điểm danh | App cũ tự gửi thông báo từ máy, nên **giữ `ATTENDANCE_NOTIFY_ON_MARK` tắt** để phụ huynh không nhận 2 lần. Thông báo vắng tự động và thông báo đính chính vẫn do backend gửi. |
| App **cũ** + backend **mới**: PayOS | Thanh toán được. Sau khi trả tiền, khách được đưa về trang kết quả trên **web** thay vì quay lại app, giống trước đây. Trạng thái khoản phí vẫn cập nhật qua webhook. |
| App **cũ**: thanh toán giả | Luôn bị từ chối trên production. |

Khi phát hành bản app **ngừng tự gửi thông báo điểm danh**: bật `ATTENDANCE_NOTIFY_ON_MARK=true` trên Render ngay trong đợt phát hành đó. Máy nào còn app cũ thì phụ huynh có thể nhận 2 lần cho tới khi cập nhật app. Có thể yêu cầu cập nhật app bắt buộc để tránh việc này.

Sau khi Đợt 1 chạy ổn trên production, tab mobile xoá cầu nối tạm `api-compat.ts`.

---

## 7. Phương án quay lui

**Nhánh A:**
- Không quay lui code; lỗi thì sửa tiếp và deploy lại.
- Nếu buộc phải quay về code trước Đợt 1: deploy lại commit cũ **và** tạo lại database trống. Dữ liệu nhập sau triển khai sẽ mất. Lý do: code cũ tìm một số dữ liệu theo dạng chuỗi nên không đọc đúng dữ liệu do code mới ghi.

**Nhánh B:**
- Nếu chưa chạy B3: chỉ cần deploy lại commit cũ.
- Nếu **đã chạy B3**: code cũ **không** đọc đúng dữ liệu đã chuẩn hoá. Ví dụ danh sách điểm danh của một buổi, lịch dạy theo giáo viên và đánh giá theo giáo viên sẽ hiện trống. Muốn quay lui thì phải làm **cùng lúc**:
  1. Deploy lại commit cũ.
  2. Khôi phục snapshot B1 (Atlas → Backup → Restore, hoặc `mongorestore --drop`).
  Dữ liệu phát sinh sau thời điểm snapshot sẽ mất, nên phải ghi lại trước khi khôi phục.
- Bản ghi điểm danh bị xoá ở B7 có bản sao đầy đủ trong `BE/reports/attendance-dedupe-<thời gian>.json`, mục `deletedAttendanceBackup`, để khôi phục từng bản nếu cần.
- Buổi học trùng ở B7 không bị xoá mà chỉ bị huỷ, kèm trường `mergedIntoSessionId` trỏ tới buổi được giữ lại.

---

## Ghi chú nội bộ (cho dev)

- Các lệnh `seed`, `seed:fresh`, `seed:admin`, `db:*`, `attendance:dedupe` chạy từ `dist`, nên cần `npm run build` trước. `ts-node` trong dự án (1.7.x) không chạy được với TypeScript 5; nâng cấp ở P1.
- `.env.example` chưa có `MONGO_AUTO_INDEX`, `ATTENDANCE_NOTIFY_ON_MARK`, `SEED_ADMIN_EMAIL`, `SEED_ADMIN_NAME`, `SEED_ADMIN_PASSWORD`, `SEED_PASSWORD`.
- Web vẫn hiện lựa chọn thanh toán giả ở `fe/components/checkout-modal.tsx` và `fe/app/payment/page.tsx`. Backend đã từ chối, phần ẩn trên giao diện là việc FE-01a.
- Web: nên bỏ hẳn tính năng đăng nhập nhanh bằng biến `NEXT_PUBLIC_QUICK_LOGIN_*` khỏi mã, thay vì chỉ dựa vào cấu hình Vercel.
- `npm run seed` / `seed:fresh` (môi trường dev): mật khẩu lấy từ `SEED_PASSWORD`, không có thì sinh ngẫu nhiên và in một lần. `seed` ghi thật cần `--apply --confirm <tên db>`. `seed:fresh` xoá dữ liệu nên bắt buộc `--confirm-wipe --confirm <tên db>`. Cả hai chỉ chạy với MongoDB ở máy này, trừ khi thêm `--force-remote` (xem `deploy-dot-2.md` mục 2.2).
