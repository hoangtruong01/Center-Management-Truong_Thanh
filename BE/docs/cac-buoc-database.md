# Các bước trên database

Dành cho người vận hành, không cần biết lập trình. File này gom mọi bước trên database của Đợt 1 đến Đợt 7 vào một chỗ. Các file `deploy-dot-*.md` vẫn giữ phần biến môi trường, thứ tự deploy và kiểm tra sau deploy.

Bước 1 đến 11 đã được diễn tập trên database tạm với dữ liệu giả: chạy thử, ghi thật, chạy lại lần hai, tắt ngang giữa chừng rồi chạy lại, database dừng khi đang ghi, khôi phục từ bản sao lưu. Bước 12 được kiểm bằng test tự động: chạy thử, ghi thật, chạy lại, chạy khi đã xong một phần.

## 1. Cần làm những gì

| Tình huống | Làm |
| --- | --- |
| Database mới, còn trống | Chỉ bước 11: `npm run db:indexes -- --all` |
| Database đang có dữ liệu | Mục 2, mục 3, rồi bước 1 đến 12 theo đúng thứ tự |
| Không nhớ đã chạy tới đâu | Làm như dòng trên. Bước đã xong thì chạy lại không đổi gì thêm |

Backend trên máy chủ phải là bản mới trước khi bắt đầu: bản trước Đợt 1 không đọc được dữ liệu đã đổi ở bước 1. Mở `<địa chỉ API>/health` để xem bản đang chạy.

Chọn giờ ít người dùng. Backend vẫn chạy được trong lúc làm, không cần tắt.

## 2. Chuẩn bị

1. Trên máy vận hành, lấy đúng mã nguồn của bản đang chạy. Mở cửa sổ lệnh trong thư mục `BE`.
2. Tạo file `BE/.env` có dòng `MONGODB_URI=...`. Không gửi chuỗi kết nối qua chat, không commit file này.
3. Chạy:

```bash
npm ci
npm run build
npm run db:indexes -- --check --all
```

Lệnh cuối chỉ đọc. Dòng đầu in `Database: <tên>`. **Đó phải là database bạn định làm.** Tên này là `<tên database>` trong mọi lệnh bên dưới.

## 3. Sao lưu (bắt buộc)

Chọn một cách:

- **Atlas có snapshot:** cluster → Backup → **Take Snapshot Now**. Chờ trạng thái Completed.
- **Gói Atlas không có snapshot:** cài [MongoDB Database Tools](https://www.mongodb.com/docs/database-tools/installation/), tạo file `ket-noi.yaml` ở **ngoài** thư mục mã nguồn, có một dòng `uri: "<chuỗi kết nối, có tên database>"`, rồi chạy:

```bash
mongodump --config=<đường dẫn>/ket-noi.yaml --gzip --out=<thư mục sao lưu>
```

Thành công khi mỗi bảng có dòng `done dumping <tên database>.<bảng> (N documents)`, và trong thư mục sao lưu có thư mục con mang tên database.

Ghi lại giờ sao lưu. Bản sao lưu có thông tin học sinh: cất nơi riêng tư, xoá khi không cần nữa.

## 4. Cách chạy mỗi bước

Bước 1 đến 10 và bước 12 đều làm bốn lượt:

1. **Chạy thử:** gõ lệnh trong bảng. Chỉ đọc, in `CHẠY THỬ (chỉ đọc)`.
2. **Đọc báo cáo** trong `BE/reports`, đối chiếu cột "Cần xem".
3. **Ghi thật:** cùng lệnh đó, thêm `--apply --confirm <tên database>`. In `GHI THẬT`.
4. **Chạy thử lại:** số việc còn lại phải bằng 0, theo cột "Xong khi".

Lệnh trong bảng đã có `--` thì viết tiếp ở cuối. Lệnh chưa có thì thêm `--` trước:

```bash
npm run grades:dedupe
npm run grades:dedupe -- --apply --confirm <tên database>
npm run attendance:dedupe -- --normalize-only --apply --confirm <tên database>
```

Thiếu `--confirm` hoặc sai tên database thì lệnh từ chối và không ghi gì.

## 5. Các bước, theo đúng thứ tự

| # | Lệnh | Việc làm | Cần xem khi chạy thử | Xong khi |
| --- | --- | --- | --- | --- |
| 1 | `npm run db:normalize-refs` | Đổi mã tham chiếu kiểu cũ (dạng chữ) sang kiểu chuẩn | `chuỗi không hợp lệ` lớn hơn 0: gửi báo cáo cho dev, các bản ghi khác vẫn đổi được | `Bản ghi đổi được: 0` |
| 2 | `npm run attendance:dedupe -- --normalize-only` | Thêm khoá ngày, giờ cho buổi học cũ | | `sessionsMissingKeys: 0`. Các số về trùng **vẫn còn**, bước 3 mới xử lý |
| 3 | `npm run attendance:dedupe` | Gộp buổi học và điểm danh trùng | `sessionsToCancel`, `attendanceToDelete`. Người phụ trách đọc báo cáo và đồng ý rồi mới ghi thật | Mọi số trong tóm tắt bằng 0, riêng `sameDayMultiSlotClasses` (lớp học nhiều buổi một ngày) chỉ để xem |
| 4 | `npm run payment-requests:backfill-period` | Gán tháng thu cho khoản thu cũ, theo ngày tạo tính giờ Việt Nam. Không xoá, không huỷ khoản nào | `duplicateGroups`: lớp có nhiều khoản chưa huỷ trong một tháng | `setPeriodKey: 0` và `setActivePeriodKey: 0`. `duplicateGroups` giữ nguyên cho tới khi quản trị viên huỷ khoản tạo nhầm |
| 5 | `npm run grades:dedupe` | Mỗi học sinh giữ một điểm cho một bài: giữ bản chấm mới nhất, xoá bản cũ | `toRemove` | `toRemove: 0` |
| 6 | `npm run submissions:dedupe` | Mỗi học sinh giữ một bài nộp: giữ bản mới nhất. Bản đó chưa chấm thì điểm của bản cũ được chép sang | `toRemove` | `toRemove: 0` |
| 7 | `npm run db:normalize-subjects` | Đổi mã môn (`math`) sang tên môn (`Toán`) | `tên khác danh sách chuẩn`: môn trung tâm tự đặt, script giữ nguyên. Tên gõ sai thì sửa tay | `Tổng: còn mã 0` |
| 8 | `npm run classes:backfill-enrollments -- --fix-auto-absent` | Ghi ngày vào lớp cho học sinh cũ, gỡ lượt vắng tự động có trước ngày đó | `autoAbsentBeforeEnrollment`: số lượt vắng sẽ gỡ | `studentsMissingRow: 0` và `autoAbsentBeforeEnrollment: 0` |
| 9 | `npm run branches:sync-status` | Thống nhất hai trường trạng thái của cơ sở. Một trong hai báo đóng thì coi là đóng | `toFix`: đọc từng cơ sở. `unknownStatus` lớn hơn 0: gửi cho dev | `toFix: 0` |
| 10 | `npm run users:unset-expiry` | Gỡ trường hạn xoá 5 năm của tài khoản, không còn dùng | | `0 còn trường expiresAt` |
| 11 | `npm run db:indexes -- --all` | Tạo index: chống trùng, tăng tốc tìm kiếm, tự xoá phiên hết hạn | Xem mục 5.1 | Mọi dòng `✓`, không có `✖` |
| 12 | `npm run scholarships:convert` | Chuyển học bổng ghi trên hồ sơ học sinh sang học bổng kiểu mới, có lịch sử. Giữ nguyên phần trăm và loại, không thời hạn. Không sửa hồ sơ | `invalid` lớn hơn 0: phần trăm ghi sai, sửa trong hồ sơ học sinh rồi chạy lại. `zeroPercent`: bật học bổng nhưng 0%, bỏ qua | `toConvert: 0` |

Bước 12 chỉ chạy khi máy chủ đã có trang Học bổng (có `GET /scholarships/settings`). Không phụ thuộc bước nào ở trên.

### 5.1 Riêng bước 11

- **Không có chế độ chạy thử.** Muốn xem trước thì dùng `npm run db:indexes -- --check --all`, dòng `•` là bảng còn thiếu index.
- Khi index đã có, MongoDB tự xoá hai loại bản ghi, không lấy lại được: **lời mời đã hết hạn quá 30 ngày** và phiên đăng nhập đã hết hạn. Cần giữ lịch sử lời mời thì xuất bảng `invitetokens` trước.
- Kiểm lại bằng `npm run db:indexes -- --check --all`: mọi dòng phải là `✓ ...: đủ index.` Đọc từng dòng, vì lệnh kiểm này không báo lỗi khi còn thiếu.
- Từ các đợt sau, chạy lại bước này mỗi khi bản mới có thêm index.
- Lịch sử rời lớp (`enrollment_history`): bảng mới, bản có tính năng bảo lưu và lịch sử lớp mới dùng tới. Index `{ studentId: 1, leftAt: -1 }` không phải loại chống trùng, chỉ giúp mở lịch sử của một học sinh nhanh hơn. Chưa tạo thì mọi thứ vẫn chạy đúng. Không có dữ liệu cũ cần đổi.
- Biên lai (`payments`): bản có [biên lai học phí](bien-lai.md) thêm hai index. `{ receiptNo: 1 }` chống trùng số biên lai, `{ receiptDue: 1 }` để tìm giao dịch còn thiếu số. Nên tạo **trước** khi deploy bản đó. Giao dịch cũ không có số nên không có dữ liệu trùng phải xử lý. Chưa tạo thì số vẫn cấp đúng nhờ bộ đếm, chỉ thiếu lớp chặn trùng ở database.
- Đơn xin nghỉ (`leaverequests`, `leaveimages`): backend tự tạo index của hai bảng này mỗi lần khởi động, không cần chạy gì thêm. Nếu log có dòng `Chưa tạo được index của leaverequests` thì khởi động lại backend hoặc chạy lại bước này. Thiếu index `uniq_active_leave_per_lesson` thì hai lần gửi cùng lúc có thể tạo hai đơn cho cùng một buổi.

## 6. Nhận ra lỗi và cách xử lý

| Thấy gì | Nghĩa là | Làm gì |
| --- | --- | --- |
| `Thiếu MONGODB_URI` | Chưa có `BE/.env`, hoặc đứng sai thư mục | Làm lại mục 2 |
| `Ghi thật cần xác nhận tên database` | Thiếu hoặc sai `--confirm` | Chưa ghi gì. Xem lại đúng database chưa rồi gõ lại |
| `Mongo...Error. Không in chi tiết vì có thể chứa chuỗi kết nối` | Mất kết nối, hoặc sai chuỗi kết nối | Kiểm mạng, địa chỉ IP được phép trên Atlas, `BE/.env`. Rồi **chạy lại đúng lệnh đó** |
| Cửa sổ lệnh bị tắt, máy mất điện khi đang ghi | Mới xong một phần | **Chạy lại đúng lệnh đó** tới khi đạt cột "Xong khi", rồi mới sang bước sau |
| `✖ Grade` hoặc `✖ Submission: còn dữ liệu trùng` ở bước 11 | Bỏ sót bước 5 hoặc 6, hoặc có bản trùng mới | Chạy bước 5, 6, rồi chạy lại bước 11. Index của các bảng khác đã tạo xong |
| `✖` ở bảng khác | Có dữ liệu trùng | Làm theo dòng `→` ngay dưới. Không có dòng đó thì gửi kết quả cho dev |
| `skipped` lớn hơn 0 ở bước 5 hoặc 6 | Có bản ghi vừa bị sửa trong lúc chạy | Chạy lại lệnh đó |
| Chạy lại hai lần mà số việc chưa về 0 | Không bình thường | Dừng, gửi kết quả cho dev |

Lệnh nào báo lỗi thì dừng ở đó, không làm bước sau.

**Báo cáo trong `BE/reports`** của bước 3, 5, 6, 8 có bản sao các bản ghi đã xoá. Bước chạy lại tạo báo cáo mới, không ghi đè báo cáo cũ. **Giữ đủ mọi báo cáo**, nhất là khi bước đó từng bị ngắt giữa chừng. Báo cáo có thông tin học sinh: không gửi lên kênh chung, không commit.

## 7. Khôi phục từ bản sao lưu

Sai vài bản ghi thì không khôi phục cả database: gửi báo cáo cho dev để nhập lại đúng bản ghi đó.

Khôi phục cả database thì **mọi thứ phát sinh sau giờ sao lưu sẽ mất**, kể cả khoản thanh toán. Ghi lại các giao dịch từ giờ đó trước khi làm, và chỉ làm khi người phụ trách đã đồng ý.

1. Dừng backend (Render → service → **Suspend**).
2. Khôi phục:
   - **Snapshot Atlas:** cluster → Backup → **Restore**.
   - **Bản mongodump:** trỏ vào **thư mục con mang tên database**, không phải thư mục cha:

   ```bash
   mongorestore --config=<đường dẫn>/ket-noi.yaml --gzip --drop <thư mục sao lưu>/<tên database>
   ```

3. Đọc dòng cuối: `N document(s) restored successfully. 0 document(s) failed to restore.` N phải bằng tổng số bản ghi lúc sao lưu. **`0 document(s) restored` nghĩa là chưa khôi phục gì**, dù lệnh không báo lỗi; thường do trỏ nhầm thư mục cha.
4. Chạy lại từ bước 1 đến bước 12. Index cũng quay về lúc sao lưu, nên không được bỏ bước 11.
5. Bật lại backend. Kiểm đăng nhập, danh sách lớp, học phí.

`--drop` thay từng bảng có trong bản sao lưu. Bảng mới xuất hiện sau giờ sao lưu vẫn còn nguyên. Thêm `--dryRun` không giúp kiểm tra: lệnh luôn báo `0 document(s) restored`.

Lần đầu nên khôi phục thử vào một database khác để quen tay.

## 8. Chưa chạy bước nào thì ảnh hưởng gì

| Bước chưa chạy | Ảnh hưởng | Mức |
| --- | --- | --- |
| 1 | Bản ghi cũ còn mã kiểu cũ không hiện trên màn hình: lớp, buổi học, điểm danh, doanh thu | Gấp |
| 2, 3 | Buổi học cũ không được so trùng theo ngày giờ. Còn bản trùng thì không tạo được index chống trùng buổi học và điểm danh | Cao |
| 4 | Khoản thu cũ không có tháng thu, nên hệ thống không chặn được việc tạo thêm khoản thứ hai cho cùng lớp, cùng tháng | Cao |
| 5, 6 | Một học sinh có thể có hai điểm, hai bài nộp cho một bài. Không tạo được index chống trùng điểm và bài nộp | Cao |
| 7 | Tìm và lọc theo môn vẫn đúng. Biểu đồ theo môn tách một môn thành hai dòng | Thấp |
| 8 | Học sinh cũ không có ngày vào lớp. Lượt vắng tự động có trước ngày vào lớp vẫn bị tính | Vừa |
| 9 | Cơ sở có thể hiện "đang mở" ở chỗ này và "đã đóng" ở chỗ khác | Vừa |
| 10 | Không ảnh hưởng chức năng nào | Thấp |
| 11 | Database không chặn được bản ghi trùng khi hai người bấm cùng lúc: email, giao dịch, khoản thu, điểm danh, buổi học, điểm, bài nộp, yêu cầu chuyển lớp. Danh sách lớn tải chậm. Phiên đăng nhập hết hạn không tự xoá, nhưng đăng nhập vẫn đúng | Gấp |
| 12 | Học phí vẫn giảm đúng, học bổng cũ vẫn hiện và sửa được. Chỉ là chưa có bản ghi riêng cho từng em | Thấp |
