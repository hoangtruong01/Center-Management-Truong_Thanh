# Triển khai Đợt 4 (Sprint 2)

> Mọi bước trên database, đúng thứ tự và cách khôi phục: xem [Các bước trên database](cac-buoc-database.md).

> Trạng thái: **đã deploy 27/12/2026** (`219ddfa`).
>
> **Bắt buộc làm đủ các bước trên database ở mục 1 trước khi nhập dữ liệu thật.**
>
> Thứ tự cho cả Đợt 3, 4, 5: sao lưu, gán kỳ thu cho khoản cũ ([Đợt 3](deploy-dot-3.md), mục 1.2), gộp điểm và bài nộp trùng ([Đợt 4](deploy-dot-4.md), mục 1.1), rồi chạy `db:indexes` một lần. Lệnh này tạo index của cả ba đợt.
>
> Task trong đợt (BE): FIN-12, DAT-03, DAT-04, DAT-05, DAT-06, DAT-11, DAT-12, PLT-03, ACC-01, ACC-02, CLS-01, CLS-02, CLS-03, LRN-10, ATT-03. Làm sau khi xong [Đợt 3](deploy-dot-3.md).

Không có biến môi trường mới.

## 1. Trước khi deploy

### 1.1 Gộp điểm trùng và bài nộp trùng (DAT-05)

Chạy **trước** `db:indexes`: còn dữ liệu trùng thì không tạo được index. Sao lưu database trước khi ghi thật.

```bash
npm run build
npm run grades:dedupe                                        # chạy thử, đọc báo cáo
npm run submissions:dedupe                                   # chạy thử, đọc báo cáo
npm run grades:dedupe -- --apply --confirm <tên database>
npm run submissions:dedupe -- --apply --confirm <tên database>
```

- Giữ bản mới nhất. Bài nộp giữ lại chưa chấm mà bản bị xoá đã chấm thì điểm được chép sang.
- Báo cáo nằm trong `BE/reports`, có **nguyên văn** các bản ghi bị xoá để nhập lại khi cần. File này chứa bài làm và nhận xét của học sinh: không gửi ra ngoài, không commit.
- Nếu script báo còn bản ghi "vừa bị sửa", chạy lại lệnh đó.

### 1.2 Index

```bash
npm run db:indexes -- --check
npm run db:indexes
```

Index mới:

- `grades.uniq_grade_assignment_student`, `grades.uniq_grade_sheet_student`: mỗi học sinh một điểm cho một bài tập, một bảng điểm.
- `submissions.uniq_submission_student_assignment`: mỗi học sinh một bài nộp cho một bài tập.
- `approvalrequests {type, status, createdAt}`: hàng duyệt của admin.
- `users {archivedAt}`, `classes {archivedAt}`: danh sách đã lưu trữ (DAT-03).
- `users {childrenIds}`, `users {childEmail}`: tìm phụ huynh của học sinh (ACC-01).
- `classes {studentIds}`: kiểm trùng lịch học sinh (CLS-03).
- `sessions {status, endTime}`: cron điểm danh (ATT-03).
- `sessions.uniq_moved_slot`: mỗi ô lịch cố định một buổi nghỉ cho mỗi buổi đã dời.
- `approvalrequests.uniq_processing_transfer_per_student`: mỗi học sinh chỉ có một yêu cầu chuyển lớp được duyệt tại một thời điểm. Thiếu index này thì không còn chặn được hai yêu cầu của cùng một em duyệt cùng lúc.

Backend mới vẫn khởi động và chạy được khi chưa có các index này, kể cả khi còn dữ liệu trùng. Lúc đó database chưa chặn được bản ghi trùng tạo cùng lúc, nên tạo index sớm sau khi gộp dữ liệu trùng. Buổi học có thêm trường `fixedStart`, không cần script cho dữ liệu cũ.

Nếu backend bản cũ còn chạy lúc này và có hai người chấm cùng lúc, bản cũ có thể trả lỗi 500 cho một trong hai. Dữ liệu không sai, chấm lại là được.

### 1.3 Mã học sinh, giáo viên, phụ huynh (DAT-06)

Không cần chạy gì. Bộ đếm (collection `counters`) tự khởi tạo từ mã lớn nhất đang có khi tạo tài khoản đầu tiên.

### 1.4 Gỡ hạn xoá 5 năm (DAT-12)

Chạy **sau** khi backend mới đã chạy, vì bản cũ vẫn ghi trường này khi tạo tài khoản. Không gấp: không có chức năng nào còn dùng trường này.

```bash
npm run users:unset-expiry                                   # chạy thử, đọc số lượng
npm run users:unset-expiry -- --apply --confirm <tên database>
```

### 1.5 CI/CD (PLT-03)

- Deploy chỉ chạy sau khi CI trên `main` xanh, và chỉ khi commit vừa kiểm vẫn là commit mới nhất của `main`. Vẫn chạy tay được bằng "Run workflow" (cách này không chờ CI).
- **Phải tắt tự deploy** trên Render (Settings → Auto-Deploy → No) và Vercel (Git → không tự deploy `main`). Nếu còn bật, hai dịch vụ này vẫn deploy ngay khi có push mà không chờ CI.
- Quy tắc mới chỉ có hiệu lực khi `cd.yml` đã nằm trên nhánh mặc định `main`.

## 2. Deploy

Backend trước, web và mobile sau: màn "Yêu cầu" của admin cần API mới. Bản web và mobile đang chạy không dùng `GET /admin/approvals`, nên không bị ảnh hưởng.

## 3. Sau khi deploy — kiểm tra nhanh

- [ ] Tạo yêu cầu chuyển lớp, duyệt: học sinh sang lớp mới, giáo viên hai lớp và phụ huynh mỗi người nhận một thông báo.
- [ ] Duyệt lại yêu cầu đó: báo "đã được xử lý".
- [ ] `GET /admin/approvals` trả `items`, `total`, `pendingCounts`.
- [ ] Đặt lại mật khẩu cho người có yêu cầu quên mật khẩu: yêu cầu tự đóng.
- [ ] Từ chối một đăng ký thử: tài khoản bị khoá, không đăng nhập được.
- [ ] Tạo một học sinh: mã liền sau mã lớn nhất hiện có.
- [ ] Màn tài chính theo lớp: lớp có học sinh quá hạn hiện đúng số tiền quá hạn, khớp báo cáo Excel.
- [ ] Lưu trữ một lớp thử có điểm danh: lớp ẩn khỏi danh sách, buổi sắp tới bị huỷ, Excel điểm danh tháng cũ vẫn có lớp. Khôi phục: lớp hiện lại, buổi đã huỷ vẫn huỷ.
- [ ] Xoá một buổi thuộc lịch cố định: bị chặn, có gợi ý dùng "Cho nghỉ".
- [ ] Dời một buổi thuộc lịch cố định sang ngày khác: lịch của học sinh hiện ô cũ là nghỉ kèm giờ mới, và buổi ở giờ mới. Admin không khôi phục được ô cũ; dời buổi về lại thì ô cũ học bình thường.
- [ ] Lưu trữ một lớp thử, lưu trữ giáo viên của lớp, rồi khôi phục lớp: bị chặn, có tên giáo viên. Đổi giáo viên của lớp rồi khôi phục: được.
- [ ] Tạo buổi trùng giờ với buổi khác của cùng giáo viên: bị chặn, có tên lớp và giờ trùng.
- [ ] Thêm học sinh vào lớp thử đã đủ sĩ số: bị chặn.
- [ ] Gán hai học sinh cho một phụ huynh thử: phụ huynh thấy cả hai và nhận thông báo. Bỏ một em: phụ huynh không xem được em đó nữa.

## 4. Thay đổi hành vi cần báo người dùng

- Khoản quá hạn hiện ngay từ 0h ngày hôm sau hạn đóng (giờ Việt Nam). Lớp có khoản quá hạn không còn hiện màu xanh, tối thiểu là vàng.
- Tạo yêu cầu chuyển lớp trước đây luôn báo "Học sinh không thuộc lớp hiện tại"; nay dùng được.
- Tài khoản bị từ chối đăng ký vẫn giữ email. Muốn cho dùng lại thì admin mở khoá tài khoản, không đăng ký mới bằng email đó được.
- Xoá người dùng, lớp, buổi học đã có dữ liệu thì chuyển thành lưu trữ, khôi phục được. Chưa có dữ liệu thì vẫn xoá hẳn. Lớp còn học sinh hoặc còn dòng ghi danh luôn được lưu trữ, chỉ lớp trống mới xoá hẳn.
- Tài khoản lưu trữ bị đăng xuất và khoá, vẫn giữ email. Giáo viên còn lớp đang hoạt động thì phải đổi giáo viên trước.
- Lưu trữ lớp sẽ huỷ các buổi sắp tới nhưng không gửi thông báo cho giáo viên, học sinh, phụ huynh.
- Lưu trữ buổi đã điểm danh thì các lượt điểm danh đó không còn được tính, cho tới khi khôi phục buổi.
- Admin gán được tối đa 10 con cho một phụ huynh; mỗi học sinh tối đa 4 phụ huynh.
- Mọi cách thêm học sinh vào lớp đều kiểm trùng lịch. Thêm hàng loạt: em trùng lịch bị từ chối kèm lý do, các em khác vẫn vào lớp. Lớp đã kết thúc, ngừng hoặc lưu trữ không gây báo trùng.
- Không xoá hoặc lưu trữ được buổi thường nằm trong lịch cố định của lớp; dùng "Cho nghỉ". Buổi đã qua bị điểm danh nhầm thì chuyển sang nghỉ kèm lý do, lượt điểm danh thôi được tính.
- Dời buổi thường khỏi ô lịch cố định: ô cũ hiện là nghỉ, lý do "Đã dời sang ...". Buổi đã dời từ trước khi deploy không được bổ sung, ô cũ của chúng vẫn hiện như đang học cho tới khi admin bấm "Cho nghỉ".
- Không khôi phục được ô cũ khi buổi đã dời còn mở: phải dời buổi đó về. Buổi đã dời bị nghỉ hoặc xoá thì khôi phục được.
- "Cho nghỉ" ở một ô lịch cố định áp dụng cho cả buổi đã xê dịch trong ô (ô 18:00, buổi 18:30). Buổi giáo viên đang xin dời cũng bị nghỉ theo, và học sinh, phụ huynh, giáo viên đều nhận thông báo.
- Báo nghỉ kèm tạo buổi bù mà bấm hai lần: chỉ có một buổi bù, lần sau báo "Buổi này đã nghỉ".
- Không khôi phục hoặc bật lại được lớp khi giáo viên của lớp đã bị lưu trữ hoặc khoá. Đổi giáo viên cho lớp trước, hoặc mở lại tài khoản giáo viên.
- Hai người cùng sửa một buổi: người ghi sau không đè mất thay đổi của người ghi trước. Ví dụ giáo viên dời giờ đúng lúc admin báo nghỉ thì buổi vẫn nghỉ.
- Dời buổi thường không gửi thông báo cho học sinh, phụ huynh (như trước).
- Danh sách học sinh vắng nhiều của admin: học sinh chưa có số điện thoại phụ huynh thì lấy số của tài khoản phụ huynh đã liên kết. Học sinh đã lưu trữ không còn trong danh sách này và không bị tính vắng từ lúc lưu trữ. Khôi phục tài khoản rồi thì các buổi trong thời gian lưu trữ vẫn không tính vắng (chỉ áp dụng cho lần khôi phục sau khi deploy).
- Không tạo, dời, mở lại được buổi trùng giờ với buổi khác của cùng giáo viên, kể cả buổi dạy thay.
- Không thêm được học sinh khi lớp đủ sĩ số. Lớp chưa đặt sĩ số tính là 30. Lớp đang vượt sĩ số giữ nguyên học sinh, chỉ không thêm mới; muốn thêm thì tăng sĩ số của lớp.
- Tỉ lệ chuyên cần ở trang tổng quan của admin không còn tính các buổi đã nghỉ, nên số có thể đổi sau khi deploy.
- Bảng xếp hạng không còn học sinh chưa có điểm hoặc chưa có buổi điểm danh.
- Chỉ gán được tài khoản giáo viên làm giáo viên của lớp, buổi học.

## Ghi chú nội bộ (cho dev)

- Mã lỗi mới: `REQUEST_ALREADY_PROCESSED` (409), `APPROVAL_TYPE_NOT_RESOLVABLE` (400).
- DAT-03: `RECORD_ARCHIVED`, `ALREADY_ARCHIVED`, `NOT_ARCHIVED`, `TEACHER_HAS_ACTIVE_CLASSES`, `SESSION_SLOT_TAKEN` (409), `CANNOT_ARCHIVE_SELF` (400).
- ACC-01: `CHILD_NOT_STUDENT`, `CHILD_ARCHIVED`, `TOO_MANY_CHILDREN` (400), `CHILD_TOO_MANY_PARENTS`, `CHILD_LINKED_BY_EMAIL` (409).
- DAT-11: `VALIDATION_FAILED`, `INVALID_TEACHER`, `CLASS_INVALID_STUDENT` (400). CLS-03: `STUDENT_SCHEDULE_CONFLICT` (400).
- `SESSION_IN_FIXED_SCHEDULE` (409) khi xoá, lưu trữ buổi thuộc lịch cố định; `delete-check` có thêm `blockedBy`.
- CLS-01: `TEACHER_CONFLICT` (409), `SESSION_RANGE_TOO_LARGE` (400, sinh buổi quá 180 ngày). `POST /sessions/bulk` và `/generate` ghi hết hoặc không ghi gì, thêm `?skipConflicts=true`. CLS-02: `CLASS_FULL`, `CLASS_BUSY` (409). Khôi phục, dời hoặc đổi lớp buổi nghỉ ở ô cũ: `SESSION_MOVED` (409). Buổi bị nhiều người sửa liên tục: `SESSION_BUSY` (409), hiện câu báo và cho thử lại. "Huỷ + bù" buổi đã nghỉ: `SESSION_ALREADY_CANCELLED` (409, trước đây 400). Buổi trả thêm `fixedStart` (giờ bắt đầu của ô lịch cố định khi buổi xê dịch trong ô, còn lại `null`) và `movedToSessionId`. Khôi phục, bật lại lớp: `CLASS_TEACHER_UNAVAILABLE` (409, kèm `teacher {_id, name}`). Chuyển lớp: `STUDENT_TRANSFER_IN_PROGRESS` (409).
- ATT-03: mỗi lượt cron ghi log số buổi, số lượt vắng, số lượt báo và thời gian chạy. Theo dõi log này sau deploy.
- `DELETE /users|classes|sessions/:id` trả `{deleted: true}` hoặc `{archived: true, warnings}`, không còn trả bản ghi đã xoá.
- Nếu phải quay về bản backend cũ: bản cũ không biết `archivedAt`, nên bản ghi đã lưu trữ sẽ hiện lại trong danh sách (tài khoản vẫn khoá, lớp vẫn ngừng).
- `GET /admin/approvals` đổi từ mảng sang `{items, total, page, limit, pendingCounts}`.
- Duyệt chuyển lớp không dùng transaction (test chạy Mongo đơn). Thứ tự: giữ chỗ yêu cầu → thêm vào lớp mới → gỡ khỏi lớp cũ (bước quyết định) → chốt yêu cầu. Lỗi thì hoàn lại; máy chủ dừng giữa chừng thì sau 2 phút duyệt lại được.
- CI dùng `mongodb-memory-server` có sẵn trong bộ test thay cho MongoDB service container.

