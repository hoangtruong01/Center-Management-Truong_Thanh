# Triển khai Đợt 6

> Trạng thái: **đã deploy 27/12/2026** (`da6658f`). **Chưa deploy**: môn học (mục 4), trùng lịch cố định và đổi giáo viên của lớp (CLS-09), từ chối điểm danh buổi đã nghỉ, điểm danh đúng ca cố định khi ngày đó có buổi khác, từ chối ngoại lệ học bổng thì huỷ khoản thu, câu lỗi tiếng Việt thay cho tiếng Anh, ghi lần chạy của tác vụ tự động (PLT-07).
>
> Task trong đợt (BE): PLT-07 (chỉ `GET /health`), CLS-08 (danh sách lớn chia trang), CLS-09 (trùng lịch giáo viên với lịch cố định). Làm sau khi xong [Đợt 5](deploy-dot-5.md).

Không có biến môi trường mới. `RENDER_GIT_COMMIT` do Render tự đặt.

## 1. Trước khi deploy

```bash
npm run build
npm run db:indexes -- --check
npm run db:indexes
```

Index mới, cho danh sách tải theo trang và lọc theo giáo viên, cơ sở:

- `users`: `{ role, branchId }`
- `classes`: `{ teacherId }` và `{ branchId, status }`
- `sessions`: `{ teacherId, startTime }`

Không có unique index nên không cần gộp dữ liệu trước. Thiếu các index này thì backend vẫn chạy đúng, chỉ chậm hơn. Chưa chạy `db:indexes` cho Đợt 3, 4, 5 thì làm theo thứ tự ghi ở đầu [Đợt 5](deploy-dot-5.md); lần chạy đó tạo luôn index của Đợt 6.

## 2. Deploy

Backend trước, web và mobile sau. Bản web và mobile đang chạy vẫn dùng được với backend mới.

**Chỉ phát hành bản web, app gọi danh sách theo trang khi `/health` đã trả đúng commit có CLS-08.** Backend cũ bỏ qua `page` và trả về cả danh sách, nên bản mới sẽ đọc sai.

## 3. Sau khi deploy — kiểm tra nhanh

- [ ] Mở `<địa chỉ API>/health`: trả `{"status":"ok","commit":"<7 ký tự>"}`. `commit` phải trùng commit mới nhất trên `main`. Chỉ phát hành app sau khi đã trùng.
- [ ] Mở `<địa chỉ API>/branches?page=1&limit=1`: trả `{"items":[...],"total":...,"page":1,"limit":1}`. Mở `<địa chỉ API>/branches`: vẫn trả danh sách như cũ.
- [ ] Trên web và app đang dùng: danh sách tài khoản, lớp, lịch học, sự cố, học phí vẫn hiện đủ.
- [ ] Xếp thử một buổi vào giờ cố định của lớp khác cùng giáo viên: web báo "Giáo viên đã có buổi dạy trùng giờ" kèm tên lớp, và không lưu buổi.
- [ ] Sau ít nhất 15 phút, gọi `GET /admin/job-runs` bằng tài khoản admin: dòng `attendance-scan` có `status` là `success`, `isLate` là `false`. Dòng `class-auto-complete` là `never` cho tới lượt chạy đầu lúc 2 giờ sáng (theo giờ của server).
- [ ] Khi bản web mới của trang học phí đã lên, bỏ hết bộ lọc: bốn số ở đầu trang phải bằng lúc trước khi đổi. Khi chọn cơ sở, danh sách và các số có thể khác trước vì nay lọc theo đúng cơ sở thay vì theo chữ trong tên lớp.

## 4. Sau khi deploy — đổi môn học cũ sang tên chuẩn

App gửi môn học bằng mã ("math"), web gửi tên ("Toán"), nên dữ liệu cũ có cả hai. Backend mới tự đổi mã sang tên khi lưu; bước này đổi những bản ghi đã lưu từ trước. Chạy **sau** khi backend mới đã lên, để không có thêm bản ghi lưu mã.

```bash
npm run build
npm run db:normalize-subjects                                  # chạy thử, đọc báo cáo
npm run db:normalize-subjects -- --apply --confirm <tên database>
npm run db:normalize-subjects                                  # chạy lại: "còn mã" phải là 0
```

- Đổi ở lớp, buổi học, tài khoản giáo viên và tên môn đã chép vào khoản thu, đơn, giao dịch. Không đụng số tiền hay trường nào khác.
- Môn trung tâm tự đặt giữ nguyên. Báo cáo liệt kê chúng ở `otherNames`; nếu có tên gõ lệch (ví dụ "Toan") thì admin sửa tay.
- Chưa chạy thì backend vẫn chạy đúng: lọc và tìm theo "Toán" vẫn ra bản ghi còn lưu "math". Riêng biểu đồ theo môn còn tách thành hai dòng.
- Chạy lại nhiều lần không sao.

## Ghi chú nội bộ (cho dev)

- Các danh sách có thêm cách gọi theo trang (`?page&limit&q&sort`): `/users`, `/classes`, `/sessions`, `/branches`, `/incidents`, `/payments/my`, `/payment-requests/class`, `/payments/admin/all`. Không gửi `page` thì trả như trước, thêm header `X-Deprecated-Unpaged: true`. Khi mọi client đã gửi `page` mới bỏ cách gọi cũ.
- `GET /payment-requests/class/summary` (Admin) trả bốn con số ở đầu trang học phí, số khoản thu và số tiền quá hạn, tính ở server. Khoản đã huỷ không được cộng.
- Môn học: gửi mã cũ của app thì backend lưu tên trong `subject.enum.ts`. App đang cài vẫn gửi mã nên không bỏ phần này.
- Trùng lịch giáo viên (CLS-09): ô lịch cố định chưa tạo buổi cũng tính là bận. Tạo, sửa, mở lại, khôi phục lớp và duyệt buổi đang chờ nay có thể trả 409 `TEACHER_CONFLICT`. Không có script, không đổi dữ liệu: lớp đang trùng từ trước giữ nguyên, chỉ thay đổi mới bị kiểm.
- Đổi giáo viên của lớp: các buổi chưa bắt đầu đang gắn giáo viên cũ chuyển sang giáo viên mới; buổi dạy thay và buổi đã học giữ nguyên.
- `GET /assignments` có thêm `ungradedCount` ở từng bài: số bài đã nộp mà chưa chấm.
- `/sessions` có `page`: admin xem cả trung tâm mà không gửi `from`, `to` thì chỉ nhận 30 ngày kể từ hôm nay.
- Quay về bản backend cũ: không cần dọn gì trên database, nhưng bản web, app đã gọi theo trang sẽ không đọc được danh sách.
- Mỗi tác vụ tự động ghi lần chạy gần nhất vào collection `job_runs` (tự tạo, mỗi tác vụ một bản ghi, không có script). Thêm `@Cron` mới thì chạy qua `recordJobRun` và khai báo trong `src/job-runs/job-runs.ts`.
- `GET /health` công khai. Database không trả lời trong 2 giây thì trả 503 `{"status":"unavailable","commit":...}`.
- Muốn đặt `/health` làm Health Check Path trên Render thì cân nhắc trước: khi database mất kết nối, Render sẽ coi backend là hỏng và khởi động lại liên tục, dù khởi động lại không sửa được database.
