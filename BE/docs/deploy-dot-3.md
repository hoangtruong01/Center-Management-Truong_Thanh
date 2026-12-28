# Triển khai Đợt 3 (Sprint 1 · Phase 1)

> Mọi bước trên database, đúng thứ tự và cách khôi phục: xem [Các bước trên database](cac-buoc-database.md).

> Trạng thái: **đã deploy 27/12/2026** (`f418ac3`).
>
> **Bắt buộc làm đủ các bước trên database ở mục 1 trước khi nhập dữ liệu thật.**
>
> Thứ tự cho cả Đợt 3, 4, 5: sao lưu, gán kỳ thu cho khoản cũ ([Đợt 3](deploy-dot-3.md), mục 1.2), gộp điểm và bài nộp trùng ([Đợt 4](deploy-dot-4.md), mục 1.1), rồi chạy `db:indexes` một lần. Lệnh này tạo index của cả ba đợt.
>
> Task trong đợt: DAT-02, DAT-01, FIN-01, FIN-03, PLT-04, FIN-02 (BE) và phần web đi kèm. Chi tiết: `docs/backlog/tasks-be.md`.

## 1. Trước khi deploy

### 1.1 Biến môi trường mới (Render → Environment) — PLT-04, đều tuỳ chọn

| Biến | Ví dụ | Ghi chú |
| --- | --- | --- |
| `APP_MIN_VERSION_IOS` | `1.4.0` | Dạng `x.y.z`. Bỏ trống: `0.0.0`, không chặn ai. |
| `APP_MIN_VERSION_ANDROID` | `1.3.2` | Như trên. |
| `APP_LATEST_VERSION` | `1.5.0` | App gợi ý cập nhật. Bỏ trống: `null`. |
| `APP_STORE_URL_IOS` | `https://apps.apple.com/...` | Chỉ nhận `https`. |
| `APP_STORE_URL_ANDROID` | `https://play.google.com/...` | Chỉ nhận `https`. |
| `MAINTENANCE_MESSAGE` | `Bảo trì đến 22:00` | Có nội dung thì app báo bảo trì. Bỏ trống khi chạy bình thường. |

Không có biến bắt buộc mới.

### 1.2 Backfill kỳ thu cho khoản thu cũ (FIN-03)

Chạy **trước** `db:indexes`. Script chỉ gán kỳ thu, không xoá và không huỷ khoản nào.

```bash
npm run build
npm run payment-requests:backfill-period                         # chạy thử, đọc báo cáo
npm run payment-requests:backfill-period -- --apply --confirm <tên database>
```

- Khoản cũ được gán kỳ `YYYY-MM` theo ngày tạo, tính theo giờ Việt Nam.
- Nếu một lớp có nhiều khoản thu chưa huỷ trong cùng tháng, script giữ kỳ cho khoản tạo sớm nhất. Các khoản còn lại nằm trong mục `duplicates` của báo cáo; admin xem và huỷ tay nếu đó là khoản tạo nhầm.

### 1.3 Index

```bash
npm run db:indexes -- --check     # chỉ xem, liệt kê index còn thiếu
npm run db:indexes                # TẠO index ngay, không có chế độ chạy thử
```

Index mới:
- `classpaymentrequests.uniq_class_active_period`: unique `{classId, activePeriodKey}`, partial theo `$exists` + `$type` (chạy được trên mọi phiên bản MongoDB). Index này chặn tạo trùng khoản thu cùng kỳ.
- `classpaymentrequests.class_payment_idempotency`: dùng cho header `Idempotency-Key`.
- `invitetokens.invite_expired_ttl`: TTL. **Ngay khi có index này, MongoDB sẽ xoá các lời mời đã hết hạn quá 30 ngày**, không khôi phục được. Cần giữ lịch sử lời mời thì xuất collection trước.

### 1.4 Giao dịch đã đối soát trước bản này (chỉ đọc)

Giao dịch admin đã "xử lý đối soát" trước đây không có kết quả hoàn/giữ, nên vẫn được tính đủ vào doanh thu. Liệt kê để đối chiếu, không tự sửa:

```js
db.payments.find(
  { status: 'success', reconciliationResolvedAt: { $exists: true }, reconciliationOutcome: { $exists: false } },
  { amount: 1, paidAt: 1, studentId: 1, reconciliationNote: 1, reconciliationResolvedAt: 1 },
)
```

## 2. Deploy

- **Deploy BE và web sát nhau.** Màn "Cần đối soát" bắt buộc gửi `outcome`: nếu chỉ một bên là bản mới thì nút "Xác nhận đã xử lý" báo lỗi 400 cho tới khi bên kia lên. Không mất dữ liệu.
- Các phần còn lại không phụ thuộc thứ tự deploy:
  - `periodKey` chưa bắt buộc.
  - `DELETE /payment-requests/class/:id` vẫn nhận request không có body.
  - `byMethod` còn khoá cũ.
- CORS thêm header `Idempotency-Key`.

## 3. Sau khi deploy — kiểm tra nhanh

- [ ] `GET /app/config` trả 200, không cần đăng nhập.
- [ ] `GET /goals`, `GET /tuition` trả 404.
- [ ] Tạo khoản thu 2 lần cùng lớp, cùng kỳ: lần 2 báo "Lớp đã có khoản thu kỳ ...".
- [ ] Huỷ một khoản thu có học sinh đang mở link PayOS: link bị huỷ trên PayOS và giao dịch chuyển sang "cancelled".
- [ ] Màn tổng quan tài chính, dashboard tài chính và dashboard admin ra cùng doanh thu tháng này. Phần "PayOS" và "Tiền mặt" không còn là 0.
- [ ] Đối soát một giao dịch "Đã hoàn tiền": doanh thu ở 3 màn giảm đúng số đã hoàn.
- [ ] Học sinh nộp bài trên web, giáo viên thấy bài ở tab "Chấm Bài" và chấm được.
- [ ] App mobile: số doanh thu ở dashboard admin khớp với web (FIN-02.MOB).

## 4. Thay đổi hành vi cần báo người dùng

- Doanh thu không còn tính giao dịch thử (FAKE), giao dịch đang chờ đối soát và học bổng. Vì vậy số liệu có thể **thấp hơn** trước đây. Số mới là số đúng.
- Mốc tháng và năm tính theo giờ Việt Nam. Giao dịch lúc 0h–7h sáng ngày 1 trước đây bị tính vào tháng trước.
- Huỷ khoản thu cần nhập lý do (5–500 ký tự). Nếu phụ huynh vẫn trả qua link cũ, tiền được ghi nhận vào danh sách "cần đối soát" để admin hoàn tiền.
- Xử lý đối soát phải chọn "Đã hoàn tiền" (nhập số tiền) hoặc "Giữ tiền". Tiền đã hoàn được trừ khỏi doanh thu của tháng thu tiền. Hệ thống không tự chuyển tiền hoàn.
- Hoàn **toàn bộ** thì khoản phí đã trả bằng giao dịch đó mở lại thành còn nợ, phụ huynh đóng lại được. Hoàn **một phần** chỉ áp dụng cho phần tiền không trả cho khoản phí nào.
- Giáo viên có thêm phần "Quản lý Bài Tập" trong tab "Chấm Bài".
- Lời mời đăng ký: mỗi lời mời chỉ dùng được 1 lần và không mời được vai trò admin.

## Ghi chú nội bộ (cho dev)

- `DELETE /payment-requests/class/:id` chuyển sang `payments/class-payment-cancel.controller.ts`, vì PaymentsModule đã import PaymentRequestsModule. Đường dẫn giữ nguyên.
- Mã lỗi mới:
  - `PAYMENT_REQUEST_ALREADY_CANCELLED` (409)
  - `PAYMENT_REQUEST_NOTHING_TO_CANCEL` (409)
  - `PAYMENT_REQUEST_DUPLICATE_PERIOD` (409)
  - `PAYMENT_REQUEST_NOT_PAYABLE` (409): khoản bị huỷ hoặc giao dịch bị thay thế trong lúc đang tạo link
  - `CLASS_HAS_NO_STUDENTS` (400)
  - `CLASS_FEE_INVALID` (400)
  - `INVITE_INVALID` (403)
  - `INVITE_ROLE_NOT_ALLOWED` (400)
- Các TODO gỡ sau 1 đợt:
  - Khoá cũ `vnpay_test/cash/scholarship` trong `byMethod` và `summary.vnpayRevenue`.
  - Bắt buộc `reason` khi huỷ khoản thu.
  - Cân nhắc bắt buộc `periodKey`.
- Không thêm index `payments {status, succeededAt}` như FIN-02 gợi ý, vì truy vấn doanh thu lọc theo `paidAt`/`createdAt`, không theo `succeededAt`. Nếu cần tối ưu thì thêm `{status: 1, paidAt: 1}` sau khi đo.
- `src/goals`, `src/tuition` vẫn giữ code (xem README trong từng thư mục); collection `goals` và `invoices` giữ nguyên.
