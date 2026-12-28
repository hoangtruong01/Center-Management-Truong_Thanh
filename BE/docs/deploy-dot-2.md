# Runbook triển khai Đợt 2 (backend + web + mobile)

> Mọi bước trên database, đúng thứ tự và cách khôi phục: xem [Các bước trên database](cac-buoc-database.md).

Làm **sau** runbook Đợt 1 (`deploy-dot-1.md`). Nếu Đợt 1 chưa triển khai thì làm Đợt 1 trước, rồi làm tiếp file này. Làm lần lượt từ trên xuống, xong bước nào thì đánh dấu bước đó.

Những gì Đợt 2 thay đổi:
- **Phân quyền:** kiểm quyền theo lớp và học sinh cho lớp, buổi học, điểm danh, điểm, nhận xét định kỳ, tài liệu và đánh giá giáo viên.
- **Thông báo:** realtime, push, thông báo bài tập.
- **Bài tập:** nộp bài có file đính kèm.
- **Báo cáo Excel:** điểm danh, công nợ, bảng điểm.
- **Lịch học:** buổi do giáo viên tạo phải chờ duyệt.
- **Tài liệu:** đóng truy cập công khai `/uploads`.

---

## 1. Trước ngày triển khai

### 1.0 Khoá JWT trên Render (bắt buộc, kiểm trước khi deploy backend)

Từ bản này, backend chạy production **không khởi động** nếu khoá ký đăng nhập còn là giá trị mẫu. Mở Render, phần Environment của backend, kiểm 2 biến `JWT_SECRET` và `REFRESH_JWT_SECRET`:

- [ ] Không biến nào bắt đầu bằng `change-me` (giá trị mẫu trong `.env.example`, không phân biệt chữ hoa chữ thường).
- [ ] Hai biến khác nhau.
- [ ] Nên là chuỗi ngẫu nhiên dài từ 32 ký tự (ví dụ tạo bằng `openssl rand -base64 48`). Ngắn hơn thì server vẫn chạy nhưng ghi cảnh báo vào log.

Cần đổi khoá thì đổi **trước** khi deploy. Đổi khoá sẽ đăng xuất mọi người: ai cũng phải đăng nhập lại trên web và app. Không dán giá trị khoá vào chat hay tài liệu.

### 1.1 Biến môi trường mới trên Render

| Biến | Giá trị | Ghi chú |
|---|---|---|
| `DOCUMENT_FILES_DIR` | bỏ trống, hoặc đường dẫn ổ đĩa gắn thêm (ví dụ `/var/data/documents`) | Nơi lưu file tài liệu. Mặc định là `uploads/documents` trong thư mục backend. |
| `SUBMISSION_FILES_DIR` | bỏ trống, hoặc ví dụ `/var/data/submissions` | Nơi lưu file bài nộp (đã có ở Đợt 1). |
| `LEAVE_FILES_DIR` | bỏ trống, hoặc ví dụ `/var/data/leave` | Nơi lưu ảnh kèm đơn xin nghỉ (thêm sau Đợt 7). Mặc định là `storage/leave` |
| `EXPO_ACCESS_TOKEN` | bỏ trống, hoặc token dự án Expo | Chỉ cần khi bật "Enhanced Security for Push Notifications". |
| `CLOUDINARY_CLOUD_NAME` | `dtwbakrv7` | Ảnh đại diện chỉ được nhận khi nằm trên tài khoản Cloudinary này. Không phải bí mật. Bỏ trống thì nhận mọi ảnh trên `res.cloudinary.com` và log cảnh báo lúc khởi động. |

**Cloudinary (chủ dự án tự làm trong trang quản trị Cloudinary, không cần code):** web và app tải ảnh đại diện thẳng lên Cloudinary bằng upload preset không ký, nên ai có tên preset cũng tải lên được. Nên siết preset đó:
- Chỉ nhận `jpg`, `png`, `webp`; dung lượng tối đa khoảng 2–5 MB.
- Thêm incoming transformation, ví dụ giới hạn 512×512. Cách này đồng thời xoá dữ liệu vị trí (EXIF/GPS) trong ảnh chụp từ điện thoại.
- Lưu vào thư mục `avatars/`, tắt ghi đè, bật tên file ngẫu nhiên.

> Render **xoá ổ đĩa sau mỗi lần deploy**. Nếu không gắn Persistent Disk và trỏ các biến trên vào đó, file tài liệu và file bài nộp sẽ mất khi deploy lại. Muốn giữ file lâu dài thì cần chọn dịch vụ lưu trữ đám mây (backlog STORAGE-01).

### 1.2 Proxy / nginx (nếu có)

- [ ] Nếu trước backend có nginx hoặc proxy phục vụ thẳng thư mục `/uploads`, **tắt** phần đó. Từ Đợt 2, file tài liệu chỉ tải qua `GET /documents/:id/file`, có kiểm quyền. Render mặc định không có proxy kiểu này.

### 1.3 Kiểm tra đánh giá giáo viên bị trùng (chỉ đọc)

Đợt 2 thêm index chống nộp trùng `uniq_submitted_feedback`. Nếu database đang có bản ghi trùng thì index không tạo được. Database mới, còn trống, thì bỏ qua bước này.

Chạy bằng `mongosh` trên đúng database. Lệnh chỉ đọc và không in thông tin học sinh:

```js
db.feedbacks.aggregate([
  { $match: { status: "submitted", classId: { $exists: true }, evaluationPeriodId: { $exists: true } } },
  { $group: { _id: { s: "$studentId", t: "$teacherId", c: "$classId", p: "$evaluationPeriodId" }, n: { $sum: 1 } } },
  { $match: { n: { $gt: 1 } } },
  { $count: "duplicateGroups" }
])
```

- Kết quả **rỗng**: không có trùng, làm tiếp bình thường.
- Có số: chạy lệnh sau để lấy `_id` các bản ghi trùng, rồi gửi cho dev. **Không tự xoá.**

```js
db.feedbacks.aggregate([
  { $match: { status: "submitted", classId: { $exists: true }, evaluationPeriodId: { $exists: true } } },
  { $group: { _id: { s: "$studentId", t: "$teacherId", c: "$classId", p: "$evaluationPeriodId" }, n: { $sum: 1 }, ids: { $push: "$_id" } } },
  { $match: { n: { $gt: 1 } } },
  { $project: { _id: 0, n: 1, ids: 1 } }
])
```

### 1.4 Kiểm tra mã phụ huynh (chỉ đọc)

Trước đây, phụ huynh tạo mà không có email của con nhận mã rỗng. Từ Đợt 2, những phụ huynh này không có mã. Database mới thì bỏ qua bước này.

```js
// Có tài khoản nào mang mã phụ huynh rỗng không (tối đa 1 kết quả)
db.users.find({ parentCode: "" }, { _id: 1, role: 1, createdAt: 1 })
// Có tài khoản không phải phụ huynh mà lại có mã phụ huynh không
db.users.countDocuments({ parentCode: { $exists: true }, role: { $ne: "parent" } })
// Index mã phụ huynh phải là unique + sparse
db.users.getIndexes().filter(i => i.key.parentCode)
```

- Lệnh đầu có kết quả: gửi cho dev. Lệnh sửa đi kèm là `db.users.updateOne({ parentCode: "" }, { $unset: { parentCode: "" } })`. **Chỉ chạy khi chủ dự án đã duyệt.**

### 1.5 Phụ huynh sẽ mất danh sách con (chỉ đọc)

Từ Đợt 2, phụ huynh chỉ thấy con khi được liên kết qua danh sách con (`childrenIds`) hoặc email của con (`childEmail`). Trước đây hệ thống còn ghép theo số điện thoại, tên hoặc mã, nên phụ huynh có thể thấy học sinh không phải con mình. Chạy 2 lệnh dưới để biết phụ huynh nào sẽ không còn thấy con sau khi deploy. Database mới thì bỏ qua bước này.

```js
// (1) Số phụ huynh chưa liên kết con bằng cách nào
db.users.countDocuments({ role: "parent",
  $and: [
    { $or: [ { childEmail: { $exists: false } }, { childEmail: null }, { childEmail: "" } ] },
    { $or: [ { childrenIds: { $exists: false } }, { childrenIds: { $size: 0 } } ] }
  ] })
// (2) Phụ huynh có email con nhưng không khớp học sinh nào
db.users.aggregate([
  { $match: { role: "parent", childEmail: { $type: "string", $ne: "" } } },
  { $lookup: { from: "users",
      let: { ce: { $toLower: { $trim: { input: "$childEmail" } } } },
      pipeline: [ { $match: { $expr: { $and: [ { $eq: ["$email", "$$ce"] }, { $eq: ["$role", "student"] } ] } } },
                  { $project: { _id: 1 } } ],
      as: "child" } },
  { $match: { child: { $size: 0 } } },
  { $project: { _id: 1, email: 1, childEmail: 1 } }
])
```

Những phụ huynh này cần admin sửa lại email của con hoặc gán con trong màn quản lý người dùng, trước hoặc ngay sau khi deploy.

### 1.6 Biến `ATTENDANCE_NOTIFY_ON_MARK`: giữ **tắt**

Từ Đợt 2, web và app mobile mới tự yêu cầu máy chủ gửi cảnh báo vắng/muộn khi giáo viên điểm danh. App mobile **cũ** vẫn tự gửi thông báo cho học sinh từ điện thoại. Nếu bật biến này, học sinh dùng app cũ sẽ nhận 2 lần. Chỉ bật khi không còn ai dùng app cũ.

---

## 2. Ngày triển khai

| # | Việc | Lệnh | Thành công khi |
|---|---|---|---|
| C1 | Deploy backend + web (đã kiểm khoá JWT ở mục 1.0) | Đưa nhánh lên `main` (CD tự deploy) | Render **Live**, Vercel build xanh |
| C2 | **Tạo index mới (bắt buộc)** | `npm run db:indexes -- --all` | Mọi dòng ✓, không có ✖. Nếu dòng Feedback báo có đánh giá trùng: các bảng khác vẫn được tạo index, riêng index chống trùng đánh giá thì chưa. Gửi danh sách lệnh in ra cho dev, xử lý xong thì chạy lại lệnh. |
| C3 | Kiểm tra lại index | `npm run db:indexes -- --check --all` | Mọi dòng `đủ index` |
| C4 | Xác nhận index chống trùng đánh giá | mongosh: `db.feedbacks.getIndexes().filter(i => i.name === "uniq_submitted_feedback")` | Có 1 kết quả |
| C5 | (Nên làm khi database có dữ liệu cũ) Ghi ngày vào lớp cho học sinh đang có trong lớp | `npm run classes:backfill-enrollments -- --fix-auto-absent` (chạy thử), đọc `reports/class-enrollments-*.json`, rồi `npm run classes:backfill-enrollments -- --fix-auto-absent --apply --confirm <tên db>` | Chạy thử lại lần nữa thì báo 0 dòng cần ghi, 0 bản cần gỡ |
| C6 | (Tuỳ chọn, chỉ khi database có dữ liệu cũ) Duyệt các buổi học do admin tạo trước đây đang ở trạng thái chờ | `npm run sessions:approve-admin` (chạy thử), đọc kết quả, rồi `npm run sessions:approve-admin -- --apply --confirm <tên db>` | Học sinh và phụ huynh thấy lại các buổi đó |
| C6b | (Nên làm khi database có dữ liệu cũ) Đồng bộ trạng thái cơ sở: app cũ chỉ ghi `isActive`, web đọc `status`, nên có thể lệch nhau | `npm run branches:sync-status` (chạy thử), đọc `reports/branches-sync-status-*.json`: phần `toFix` là cơ sở sẽ sửa (một trong hai cờ báo đóng thì coi như đóng), `unknownStatus` là cơ sở có trạng thái lạ, script không sửa, gửi dev xem. Rồi `npm run branches:sync-status -- --apply --confirm <tên db>` | Chạy thử lại lần nữa thì `toFix` = 0 |
| C7 | (Tuỳ chọn) Liệt kê file tài liệu và file bài nộp mồ côi, xem mục 2.1 | `npm run documents:orphans -- --out ./reports/document-orphans.json` và `npm run submissions:orphans -- --out ./reports/submission-orphans.json` | Có 2 báo cáo, script không xoá gì |
| C8 | Kiểm tra sau triển khai (mục 3) | | |

Các lệnh `npm run ...` chạy trong thư mục `BE`, sau `npm run build`, với `.env` của đúng môi trường đó. Lệnh nào có `--apply` thì **chủ dự án tự chạy** sau khi đã đọc kết quả chạy thử.

**Lượt quét điểm danh đầu tiên sau deploy** (tự chạy trong vòng 15 phút) sẽ ghi "vắng tự động" cho học sinh chưa được điểm danh ở các buổi đã duyệt, đã kết thúc trong 30 ngày qua. Lượt bù này không gửi thông báo nào. Trước Đợt 2, hệ thống chỉ ghi những bản này khi có người mở xem. Vì vậy báo cáo điểm danh của 30 ngày đó có thể tăng số "vắng tự động". Số mới khớp với những gì người dùng đã thấy trên app.

**Ngày vào lớp:** hệ thống chỉ tính vắng ở các buổi bắt đầu từ ngày học sinh vào lớp. Học sinh vào lớp từ Đợt 2 trở đi được ghi đúng ngày. Với dữ liệu cũ, hệ thống suy ngày vào lớp từ ngày duyệt chuyển lớp, hoặc ngày tạo tài khoản nếu không có lần chuyển lớp nào. Lượt bù 30 ngày chỉ ghi vào database khi ngày vào lớp là ngày thật hoặc ngày duyệt chuyển lớp. Nếu ngày vào lớp chỉ suy từ ngày tạo tài khoản, app vẫn hiện "vắng tự động" nhưng không ghi vào database. Bước C5 lưu các ngày suy ra này vào database. Với `--fix-auto-absent`, bước này còn gỡ các bản "vắng tự động" nằm trước ngày vào lớp, sao lưu chúng vào file `.applied.json`, và không bao giờ đụng bản do người điểm danh. Database mới thì bỏ qua C5.

### 2.1 Dọn file tài liệu mồ côi (tuỳ chọn, chủ dự án quyết định)

1. Chạy lệnh ở bước C7. Script chỉ đọc. Xem 3 phần trong báo cáo:
   - **"mồ côi"**: file không có tài liệu nào trỏ tới. Thường do upload bị từ chối trước bản sửa kiểm tra file, hoặc server dừng giữa lúc ghi file và lúc lưu dữ liệu.
   - **"app KHÔNG đọc thư mục này"**: thư mục cũ, không còn được dùng sau khi đã đặt `DOCUMENT_FILES_DIR`.
   - **"Document trỏ tới file không còn trên đĩa"**: tải về sẽ báo không tìm thấy. Nhờ giáo viên tải lại, hoặc xoá tài liệu đó.
2. Báo cáo file bài nộp có 4 nhóm:
   - **A, file trên đĩa không có bản ghi:** rác, có thể xoá theo cách ở bước 3.
   - **B, bản ghi mà file đã mất:** tải về sẽ báo không tìm thấy. Thường do Render xoá ổ đĩa khi deploy lại.
   - **C, file chờ nộp bị bỏ dở:** học sinh tải lên nhưng không bấm nộp quá 30 ngày, hoặc bài tập hay tài khoản đã bị xoá.
   - **D, bài nộp dở dang:** bài nộp đã trỏ tới file nhưng bản ghi file chưa gắn vào bài. **Không xoá.** Gửi cho dev để gắn lại.
3. Muốn xoá: sao lưu thư mục tài liệu trước. Chỉ xoá tay các file có tên trong báo cáo vừa chạy, và chỉ file đã cũ hơn vài giờ (để không xoá file của upload đang chạy dở). Xong thì chạy lại script để đối chiếu.

**Vì sao C6:** trước Đợt 2, buổi học do admin tạo có thể còn ở trạng thái "chờ duyệt". Buổi chờ duyệt thì học sinh và phụ huynh không thấy, và hệ thống không tự ghi vắng. Lệnh mặc định chỉ chạy thử, và chỉ xét buổi trong tương lai. Muốn xét cả buổi đã qua thì thêm `--include-past`. Database mới thì bỏ qua bước này.

### 2.2 Script cũ ghi thẳng vào database (không nằm trong các bước triển khai)

Các script dưới đây **không cần chạy** khi triển khai Đợt 2. Ghi ở đây để ai cần chạy thì gọi đúng cờ. Từ bản này, script ghi dữ liệu mặc định chỉ chạy thử: đếm và in số bản ghi sẽ đổi, không in dữ liệu học sinh hay thanh toán. Muốn ghi thật phải thêm `--apply --confirm <tên db>`, trong đó `<tên db>` là tên database script in ở dòng `Database: ...` khi chạy thử. Chạy trong thư mục `BE`.

**Phải `npm run build` lại trước khi chạy** các lệnh `npm run ...` và `node dist/...`. Bản `dist` cũ chưa có lớp chặn: ví dụ `npm run drop-test-db` bản cũ xoá ngay, không có chạy thử.

Các script khởi động cả backend (`seed`, `seed:fresh`, 2 script lớp, `debug-classes`) tự tắt việc tạo index, tạo collection và cron trong lúc chạy, nên chạy thử không ghi gì vào database. `MONGODB_URI` thiếu hoặc sai dạng thì script dừng trước khi kết nối. Không kết nối được thì script dừng ngay và chỉ in tên lỗi, không in chuỗi kết nối hay tên máy chủ.

| Script | Chạy thử (mặc định) | Ghi thật |
|---|---|---|
| Bổ sung chi nhánh và môn học cho các khoản thanh toán cũ | `node --env-file=.env backfill-payments.js` | `node --env-file=.env backfill-payments.js --apply --confirm <tên db>` |
| Bổ sung tên môn cho các khoản thanh toán thành công | `node --env-file=.env deep_backfill_subjects.js` | `node --env-file=.env deep_backfill_subjects.js --apply --confirm <tên db>` |
| Đổi mã giáo viên, cơ sở, học sinh trong lớp từ chuỗi sang ObjectId | `node dist/scripts/fix-class-teacher-ids.js` | `node dist/scripts/fix-class-teacher-ids.js --apply --confirm <tên db>`. Nên dùng `npm run db:normalize-refs` thay script này. |
| Tạo 2 lớp demo cho giáo viên demo | `node dist/scripts/create-classes-for-manh.js` | `node dist/scripts/create-classes-for-manh.js --apply --confirm <tên db>`. Không chạy khi `NODE_ENV=production`. |
| Xoá database `test` thừa | `npm run drop-test-db` | `npm run drop-test-db -- --apply --confirm test`. Trước khi chạy, mở Render xem `MONGODB_URI` của backend có ghi tên database không: không ghi thì production đang dùng chính `test`, **không chạy**. Script từ chối nếu `MONGODB_URI` ở máy đang chạy không ghi tên database, ghi `test`, hoặc còn biến `$...` chưa thay. Script cũng từ chối nếu `test` có collection của app (`users`, `classes`, `branches`, `sessions`, `payments`), vì đó có thể là database thật của môi trường khác: kiểm tay rồi xoá bằng mongosh nếu chắc chắn. |
| Tạo dữ liệu demo còn thiếu (3 cơ sở, 4 tài khoản `@example.com`, 3 lớp, buổi học 7 ngày tới) | `npm run seed` (in sẽ tạo gì) | `npm run seed -- --apply --confirm <tên db>`. Không xoá gì. Chỉ chạy với MongoDB trên máy đang chạy lệnh (`localhost`, `127.0.0.1`), database ở máy khác phải thêm `--force-remote`. Không chạy khi `NODE_ENV=production`. |
| Xoá sạch rồi tạo lại dữ liệu demo | Không có chạy thử | `npm run seed:fresh -- --confirm-wipe --confirm <tên db>`. Chỉ chạy được với MongoDB trên máy đang chạy lệnh (`localhost`, `127.0.0.1`). Database ở máy khác phải thêm `--force-remote`. Không chạy khi `NODE_ENV=production`. **Không bao giờ chạy trên database thật.** |

`seed` và `seed:fresh` coi `localhost` là máy đang chạy lệnh. Nếu đang mở SSH tunnel từ `localhost` tới database thật thì script không phân biệt được: đóng tunnel trước khi chạy seed. `MONGODB_URI` còn biến `${...}` hoặc `$TEN` chưa thay thì script từ chối; mật khẩu có ký tự `$` thì ghi thành `%24`.

---

## 3. Kiểm tra sau triển khai

- [ ] **Tài liệu.** Học sinh tải được tài liệu của lớp mình. Mở thẳng `<BACKEND_URL>/uploads/documents/<tên file>` thì **không** tải được.
- [ ] **Bài tập.** Giáo viên giao bài, học sinh nhận thông báo "Bài tập mới". Học sinh nộp bài có file. Giáo viên chấm điểm, học sinh nhận thông báo "đã chấm" (không ghi điểm).
- [ ] **Buổi học.** Giáo viên tạo buổi thì buổi ở trạng thái chờ duyệt. Admin duyệt xong, giáo viên nhận thông báo.
- [ ] **Buổi bù.** Giáo viên gửi yêu cầu buổi bù trên app. Admin duyệt trên web. Học sinh và phụ huynh của lớp nhận đúng **1** thông báo "Lịch học bù".
- [ ] **Báo cáo Excel.** Admin xuất được 3 báo cáo: điểm danh, công nợ học phí, bảng điểm. Trong file không có số điện thoại hay email.
- [ ] **Đánh giá giáo viên.** Màn "Đánh giá về tôi" trên web chỉ hiện số tổng hợp. Lớp dưới 3 lượt đánh giá thì hiện "—" và dòng "Cần ít nhất 3 đánh giá".
- [ ] **Ngày vào lớp.** Thêm một học sinh vào lớp hôm nay. Các buổi trước hôm nay không hiện "vắng tự động" cho học sinh đó.
- [ ] **Nhập người dùng.** Nhập file `.xlsx` thật thì thành công. Đổi đuôi một file khác thành `.xlsx` rồi nhập thì bị từ chối kèm câu hướng dẫn.
- [ ] **Mật khẩu tạm.** Admin tạo một tài khoản trên web: mật khẩu tạm hiện 1 lần. Đăng nhập bằng mật khẩu đó thì bị yêu cầu đổi mật khẩu. Admin bấm "Cấp lại mật khẩu": mật khẩu cũ không đăng nhập được nữa.
- [ ] **Thông báo điểm danh.** Giáo viên điểm danh trên web, đánh một học sinh vắng: học sinh và phụ huynh nhận đúng **1** cảnh báo. Đánh "có mặt" thì không có thông báo.
- [ ] **Hồ sơ.** Giáo viên, học sinh, phụ huynh tự sửa được tên và số điện thoại trên web.
- [ ] **Cảnh báo vắng.** Màn điểm danh của admin trên web có khối "cần gọi điện ngay" và tỉ lệ 30 ngày trên từng lớp.
- [ ] **Log Render.** Không có lỗi `E11000` lúc khởi động.

### 3.1 Kiểm tay trên app mobile (bản mới)

Chuẩn bị: 2 điện thoại; 4 tài khoản demo (admin, giáo viên, học sinh, một phụ huynh có từ 2 con); một lớp có lịch học cố định vào ngày mai. Dòng có ★ dễ hỏng nhất, làm trước.

**A. Đăng nhập (mọi vai trò)**
- [ ] ★ Tài khoản học sinh nhưng chọn vai trò "Giáo viên" rồi đăng nhập → hiện câu báo, không vào được app.
- [ ] ★ Chọn sai cơ sở rồi đăng nhập → hiện "Tài khoản không đăng nhập được ở cơ sở này".
- [ ] ★ Nhập sai mật khẩu 5 lần liền → bị tạm khoá; nút đăng nhập hiện thời gian chờ (ví dụ "Thử lại sau 14:05") và không bấm được.
- [ ] Hết thời gian chờ, nhập đúng mật khẩu → vào app bình thường.
- [ ] ★ Đăng nhập bằng mật khẩu tạm vừa được cấp → app bắt đổi mật khẩu ngay; chưa đổi thì không vào được màn khác.
- [ ] ★ Vào Hồ sơ, đổi mật khẩu → vẫn ở lại app. Đăng xuất rồi vào lại bằng mật khẩu mới thì được.
- [ ] ★ Máy 1 đang dùng tài khoản X; admin khoá tài khoản X → máy 1 bị đăng xuất ở thao tác tiếp theo, hiện "Phiên đăng nhập đã hết hiệu lực. Vui lòng đăng nhập lại".

**B. Admin**
- [ ] ★ Lịch, ngày mai, bấm một buổi của lớp cố định → thấy nút "Nghỉ buổi này".
- [ ] Để trống lý do rồi bấm "Cho nghỉ" → báo "Cần nhập lý do nghỉ", buổi chưa bị huỷ.
- [ ] ★ Nhập lý do "GV ốm", bấm "Cho nghỉ" → có dòng "Học sinh, phụ huynh và giáo viên sẽ nhận thông báo"; ô buổi đó đổi ngay thành "Nghỉ · GV ốm".
- [ ] ★ Bấm lại buổi đã nghỉ, chọn "Khôi phục buổi" → buổi trở lại bình thường (học sinh không được báo lại).
- [ ] Buổi đã qua giờ bắt đầu, hoặc buổi học bù → không có nút Nghỉ / Khôi phục.
- [ ] Điểm danh: chuyển tuần trước / sau → danh sách buổi đổi theo tuần; trạng thái đúng (Đã học, Đang học, Sắp học, Chờ duyệt, Đã huỷ). Buổi vừa cho nghỉ hiện "Đã huỷ".
- [ ] Cảnh báo vắng: học sinh vắng nhiều có nhãn "Vắng N buổi liền" hoặc "Vắng X%", khớp thực tế.
- [ ] ★ Thanh toán: bấm từng tab trạng thái → mỗi tab chỉ hiện đúng loại phiếu.
- [ ] Phiếu tiền mặt phụ huynh báo đã trả → ở tab chờ xác nhận; admin xác nhận xong thì sang tab đã thanh toán.
- [ ] ★ Tài chính: tỉ lệ đã đóng của từng lớp hiện dạng 0–100% (lớp thu một nửa là 50%, không phải 0.5%).
- [ ] Thông báo khẩn cấp hiện màu đỏ, nổi bật; thông báo chuyển lớp có biểu tượng riêng.
- [ ] Sự cố: báo một sự cố mới → xuất hiện trong danh sách; sự cố đã xử lý hiện tên người xử lý.

**C. Giáo viên**
- [ ] ★ Lịch: buổi admin vừa cho nghỉ hiện "Nghỉ · GV ốm", không bấm điểm danh được.
- [ ] ★ Mục Thông báo có "Lớp nghỉ học" kèm ngày giờ và lý do.
- [ ] Buổi đã khôi phục → điểm danh lại được bình thường.
- [ ] Bảng lương: kỳ đã chi có ngày chi; kỳ chưa chi hiện "—".
- [ ] Xem điểm: tên loại điểm hiển thị bằng tiếng Việt, không hiện mã như "giua_ky".

**D. Học sinh**
- [ ] ★ Lịch: buổi bị cho nghỉ hiện "Nghỉ · lý do", KHÔNG hiện "Vắng".
- [ ] ★ Buổi đã qua mà giáo viên chưa điểm danh → để trống, không hiện "Vắng".
- [ ] Buổi đã điểm danh → hiện đúng Có mặt / Vắng / Muộn.
- [ ] Kéo màn lịch xuống làm mới ngay sau khi admin cho nghỉ → buổi đó đổi sang "Nghỉ".
- [ ] Có thông báo "Lớp nghỉ học".

**E. Phụ huynh (có từ 2 con)**
- [ ] ★ Lịch: đổi qua lại giữa các con → lịch đổi đúng; buổi nghỉ của con nào chỉ hiện ở con đó.
- [ ] ★ Đổi con nhanh nhiều lần → không hiện "Vắng" sai, không lẫn lịch con khác.
- [ ] ★ Thanh toán: thấy phiếu của tất cả các con, mỗi mục ghi tên con và số tiền của con đó; ô tổng ghi "của N con".
- [ ] Trang chủ: ô "Cần thanh toán" ghi rõ của mấy con.
- [ ] Phụ huynh chưa liên kết con → trang chủ hiện "Chưa liên kết tài khoản con", không hiện mãi "Đang tải...".
- [ ] Có thông báo "Lớp nghỉ học" của con.

### 3.2 Kiểm tay trên web (bản mới)

Chuẩn bị: 1 máy tính, 2 trình duyệt (hoặc 1 cửa sổ ẩn danh); 4 tài khoản demo như mục 3.1; một lớp có lịch cố định vào ngày mai; một cơ sở còn lớp học. Dòng có ★ dễ hỏng nhất, làm trước.

**A. Đăng nhập (mọi vai trò)**
- [ ] ★ Tài khoản học sinh nhưng chọn vai trò "Giáo viên" → hiện "Tài khoản không đăng nhập được ở mục này", không vào được.
- [ ] ★ Chọn sai cơ sở → hiện "Tài khoản không đăng nhập được ở cơ sở này".
- [ ] ★ Sai mật khẩu 5 lần liền → báo bị tạm khoá kèm số phút chờ. Lần thứ 6 nhập ĐÚNG mật khẩu vẫn bị chặn.
- [ ] Admin mở khoá hoặc cấp lại mật khẩu cho tài khoản đó → đăng nhập được ngay, không phải chờ.
- [ ] ★ Trình duyệt 1 đang dùng tài khoản X; admin khoá X ở trình duyệt 2 → trình duyệt 1 về màn đăng nhập ở thao tác tiếp theo, hiện "Phiên đăng nhập đã hết hiệu lực. Vui lòng đăng nhập lại".
- [ ] ★ Hồ sơ → Đổi mật khẩu, nhập sai mật khẩu hiện tại → hiện "Mật khẩu hiện tại không đúng". Mật khẩu mới "12345678" → bị từ chối vì quá phổ biến.
- [ ] ★ Đổi đúng → vẫn ở lại web; trình duyệt thứ hai đang đăng nhập cùng tài khoản về màn đăng nhập ở thao tác tiếp theo.
- [ ] Hồ sơ → Đăng xuất khỏi mọi thiết bị → xác nhận → cả 2 trình duyệt về màn đăng nhập.
- [ ] Đăng nhập học sinh ở cơ sở thứ 2 → đăng xuất → màn đăng nhập chọn sẵn cơ sở thứ 2. Đăng nhập thất bại thì lần sau không đổi cơ sở chọn sẵn.

**B. Admin**
- [ ] ★ Lịch, ngày mai, bấm ô của lớp cố định → trong chi tiết lớp có khối "🚫 Nghỉ buổi này".
- [ ] Để trống lý do → nút "Xác nhận nghỉ" không bấm được. Gõ quá 200 ký tự → bộ đếm đỏ, nút vẫn khoá.
- [ ] ★ Nhập "GV ốm", xác nhận → báo thành công; ô đó hiện mờ, tên lớp gạch ngang, nhãn "Nghỉ · GV ốm"; ô không biến mất, không có thêm thẻ thứ hai.
- [ ] ★ Bấm lại ô đó → khối "Buổi này đang nghỉ" có lý do; "Khôi phục buổi" → ô trở lại bình thường, có câu nhắc "Học sinh chưa được báo lại, hãy nhắn lớp nếu cần".
- [ ] Ô hôm qua, hoặc hôm nay đã qua giờ bắt đầu → không có khối Nghỉ / Khôi phục.
- [ ] Xem theo tháng → ô nghỉ vẫn hiện "Nghỉ · lý do".
- [ ] ★ Sửa buổi học, đổi giờ ngay khi vừa mở (mạng chậm càng dễ thấy) → giờ vừa đổi vẫn còn, không nhảy về giá trị cũ khi danh sách lớp tải xong.
- [ ] ★ Xoá một cơ sở còn lớp học → bị chặn, hiện "Cơ sở còn lớp học hoặc tài khoản. Hãy chuyển sang Tạm ngưng thay vì xoá."; cơ sở vẫn còn.
- [ ] ★ Thanh toán, tab lịch sử: mặc định "Từ ngày" là 90 ngày trước, "Đến ngày" là hôm nay. Đổi "Từ ngày" sang một năm trước → hiện thêm giao dịch cũ (nếu có). Bấm "90 ngày gần nhất" → về khoảng mặc định.

**C. Giáo viên**
- [ ] ★ Thời khoá biểu, tuần có buổi vừa cho nghỉ → ô đó xám, gạch ngang, nhãn "Nghỉ · GV ốm".
- [ ] ★ Bấm vào ô nghỉ → KHÔNG mở bảng điểm danh.
- [ ] Sau khi admin khôi phục buổi, tải lại trang → ô trở lại bình thường, mở được điểm danh.
- [ ] ★ Chấm điểm: bấm "Chấm Điểm" phiếu A rồi bấm nhanh phiếu B → nút mờ trong lúc tải, không mở nhầm danh sách học sinh của phiếu kia.

**D. Học sinh**
- [ ] ★ Lịch trên trang chủ: buổi bị cho nghỉ hiện "🚫 Nghỉ", KHÔNG hiện "Vắng".
- [ ] ★ Buổi đã qua mà giáo viên chưa điểm danh → để trống, không hiện "Vắng".
- [ ] Buổi đã điểm danh → hiện đúng Có mặt / Vắng / Muộn.

**E. Phụ huynh (có từ 2 con)**
- [ ] ★ Lịch trên trang chủ: đổi qua lại giữa các con → buổi nghỉ của con nào chỉ hiện ở con đó, không hiện "Vắng" sai.
- [ ] ★ Trang thanh toán: chọn từng con thì thấy đúng các khoản của con đó; con chỉ liên kết qua email học sinh cũng có trong danh sách.
- [ ] Mở chi tiết một khoản đã trả → không hiện email của người trả.

---

## 4. Thay đổi người dùng sẽ thấy (cần báo trước)

| Thay đổi | Ai thấy |
|---|---|
| Tỉ lệ chuyên cần tính **đi muộn là có mặt**. Tỉ lệ có thể tăng, thứ hạng chuyên cần có thể đổi. | Học sinh, phụ huynh, giáo viên, admin |
| Giáo viên không còn thấy điểm và thời điểm của từng lượt đánh giá. Nhận xét chỉ hiện khi lớp có từ 3 lượt trở lên. | Giáo viên |
| Buổi học do giáo viên tạo phải chờ admin duyệt. | Giáo viên, admin |
| Tài khoản do admin tạo, hoặc vừa được admin đặt lại mật khẩu, phải đổi mật khẩu ở lần đăng nhập đầu. | Mọi người |
| Học sinh và phụ huynh chỉ thấy tối đa 20 dòng trên bảng xếp hạng, trong cơ sở của mình. | Học sinh, phụ huynh |
| Tab "Lương" của admin tạm ẩn cho tới khi chốt quy tắc chia lương. | Admin |
| Học sinh mới vào lớp không còn bị tính vắng ở các buổi trước ngày vào lớp. Tỉ lệ chuyên cần của các em có thể tăng. | Học sinh, phụ huynh, giáo viên, admin |
| Tài khoản mới, và tài khoản được cấp lại mật khẩu, nhận **mật khẩu tạm riêng**, chỉ hiện 1 lần cho admin. Không còn mật khẩu mặc định dùng chung. File kết quả nhập từ Excel có cột mật khẩu tạm; xoá file sau khi đã giao cho người dùng. | Admin |
| Học sinh và phụ huynh chỉ nhận thông báo điểm danh khi **vắng hoặc đi muộn**, mỗi buổi 1 lần. Không còn thông báo "có mặt" / "có phép". Phụ huynh chỉ liên kết với con qua email giờ cũng nhận được cảnh báo. | Học sinh, phụ huynh |
| Giáo viên điểm danh theo buổi trên web giờ lưu được (trước đây luôn báo lỗi). | Giáo viên |
| Giáo viên tự sửa tên, số điện thoại, ảnh. Trình độ và ghi chú do trung tâm cập nhật. | Giáo viên |
| Khi tạo hoặc duyệt buổi học, có cảnh báo học sinh trùng lịch lớp khác. Chỉ cảnh báo, vẫn lưu và duyệt được. | Admin, giáo viên |
| Nhập danh sách người dùng không nhận vai trò admin. | Admin |
| Phụ huynh chỉ thấy con đã được liên kết bằng email của con hoặc do admin gán. Phụ huynh chỉ được ghép theo số điện thoại hoặc tên sẽ không còn thấy con, xem mục 1.5. | Phụ huynh, admin |
| Giáo viên xem danh sách người dùng chỉ thấy tên và mã, không còn số điện thoại, ngày sinh, học bổng. | Giáo viên |
| Nhập danh sách người dùng chỉ nhận file `.xlsx`. File `.xls` hoặc `.csv` cần mở bằng Excel rồi lưu lại dạng `.xlsx`. Trước đây các file này cũng chưa từng nhập được. | Admin |
| Đăng nhập sai 5 lần trong 15 phút thì tài khoản bị tạm khoá 15 phút; admin đặt lại mật khẩu (hoặc mở khoá tài khoản) sẽ mở ngay. | Mọi người dùng, admin |
| Admin cho lớp nghỉ một buổi trong lịch cố định ("Nghỉ buổi này"), hoặc huỷ một buổi đã duyệt: học sinh, phụ huynh và giáo viên nhận thông báo "Lớp nghỉ học" kèm ngày giờ và lý do. Buổi đã bắt đầu hoặc đã điểm danh thì không cho nghỉ. Khôi phục buổi thì không gửi thông báo lại. | Admin, giáo viên, học sinh, phụ huynh |
| Trên lịch, buổi bị huỷ hiện "Nghỉ" thay vì biến mất hoặc hiện như có học. Học sinh không còn bị hiện "Vắng" vào ngày lớp nghỉ hoặc buổi chưa được duyệt. | Mọi người |
| Đổi mật khẩu, bị admin đặt lại mật khẩu hoặc bị khoá: mọi thiết bị đang đăng nhập tài khoản đó bị đăng xuất. | Mọi người |
| Màn hình đăng nhập (web) nhớ cơ sở của lần đăng nhập thành công gần nhất và chọn sẵn cơ sở đó. Chỉ lưu mã cơ sở trên trình duyệt, không lưu email hay mật khẩu. Admin không chọn cơ sở nên không ảnh hưởng. | Giáo viên, học sinh, phụ huynh |
| Thông báo đẩy trên màn hình khoá chỉ còn câu chung (ví dụ điểm danh, chuyển lớp), không ghi lý do nghỉ buổi hay nội dung chi tiết. Nội dung đầy đủ xem trong ứng dụng. | Mọi người dùng app |
| "Quên mật khẩu" luôn hiện cùng một câu, dù email có tài khoản hay không. Nhập sai email sẽ không được báo sai; không thấy admin liên hệ thì gọi trực tiếp trung tâm. | Mọi người |
| Giáo viên chỉ gửi được thông báo cho học sinh các lớp mình dạy hoặc phụ huynh của các em. | Giáo viên |

---

## 5. App mobile cũ và mới

- Bản app mới cần **build EAS mới**. Muốn có push thật thì làm thêm trước khi build: `eas init`, tải khoá FCM (Android) và APNs (iOS) lên EAS.
- App **cũ** + backend **mới**:
  - **Màn "Đánh giá về tôi" của giáo viên** sẽ hiện 0 sao và "Invalid Date" trên từng nhận xét. Nguyên nhân: backend không còn trả điểm và ngày của từng lượt. Phần còn lại vẫn chạy. Hết lỗi khi giáo viên cập nhật app.
  - **Tải tài liệu** trên app cũ vốn đã lỗi từ trước (app gửi mã đăng nhập trên đường dẫn, backend chưa từng nhận cách này). App mới đã sửa.
  - **Giáo viên đăng tài liệu** trên app cũ vốn đã lỗi từ trước (app gửi sai địa chỉ). App mới đã sửa.
  - **Thông báo học bù:** backend mới tự báo học sinh và phụ huynh khi buổi bù được duyệt. Nếu admin tạo buổi bù bằng app **cũ**, app cũ vẫn gửi thêm một thông báo nữa, nên phụ huynh nhận 2 lần. Trong thời gian chuyển đổi, admin nên tạo buổi bù trên web.
  - **Phản hồi sự cố:** backend mới tự báo người đã báo sự cố khi admin chuyển sang "Đang xử lý", "Đã giải quyết" hoặc "Từ chối" (push trên màn hình khoá chỉ có câu chung, ghi chú của admin xem trong app). Nếu admin cập nhật sự cố bằng app mobile **cũ**, app cũ vẫn tự gửi thêm một thông báo, nên người báo nhận 2 lần, và thông báo của app cũ vẫn hiện nguyên ghi chú trên màn hình khoá. Trong thời gian chuyển đổi, admin nên xử lý sự cố trên web.
  - **Màn tài khoản của admin** trên app cũ: nút "Vô hiệu hóa / Kích hoạt" vốn đã lỗi từ trước (app gửi sai trường). App mới đã sửa thành Khoá / Mở khoá / Duyệt.
  - **Thông báo điểm danh** trên app cũ: app cũ tự gửi thông báo cho học sinh, không gửi cho phụ huynh. App mới để máy chủ gửi cho cả hai. Xem mục 1.6.
- Thứ tự deploy: **backend trước**, rồi mới phát hành app mới. Nếu web lên trước backend vài phút: điểm danh trên web vẫn lưu được nhưng chưa gửi thông báo, chưa có cảnh báo học sinh trùng lịch, và đăng nhập web tự thử lại theo cách cũ (xem dòng dưới).
- **Đăng nhập (SEC-03 3.4):** web và app mới gửi thêm vai trò và cơ sở khi đăng nhập. Backend cũ sẽ từ chối các trường này (lỗi 400), nên **backend phải lên trước** web và app mới. Phòng khi lệch giờ deploy, web và app mới gặp lỗi 400 này thì tự đăng nhập lại một lần không kèm vai trò và cơ sở. App cũ với backend mới vẫn đăng nhập bình thường.
- **Thu hồi phiên (SEC-03 3.2):** deploy **không** đăng xuất ai, token đang lưu trên máy vẫn dùng được. Từ sau deploy, đổi mật khẩu, admin đặt lại mật khẩu, khoá tài khoản sẽ đăng xuất mọi thiết bị của tài khoản đó. Riêng người dùng app/web **cũ** tự đổi mật khẩu sẽ bị đăng xuất ngay trên chính máy đó và phải đăng nhập lại bằng mật khẩu mới (app mới thì không). Lần đổi mật khẩu bắt buộc sau đăng nhập lần đầu không đăng xuất.
- **Thông báo đẩy khi bị đăng xuất từ xa:** máy bị đăng xuất từ xa (đổi mật khẩu, admin đặt lại mật khẩu hoặc khoá tài khoản, đăng xuất mọi thiết bị) không nhận thông báo đẩy nữa. Lần đổi mật khẩu bắt buộc thì không ảnh hưởng.
- Nên yêu cầu giáo viên cập nhật app ngay sau khi phát hành.

---

## Ghi chú nội bộ (cho dev)

- Index mới của Đợt 2:
  - `feedbacks.uniq_submitted_feedback`: unique, partial theo `status=submitted`.
  - `feedbacks (teacherId, status)`.
  - `messages.msg_pair_time` và `messages.msg_unread`: giúp mở và đếm tin nhắn chat nhanh hơn.
  - Index của push tokens và notifications (`readBy`, `dedupeKey`): `db:indexes -- --all` tự tạo.
- **Chat:** client phải cập nhật token và kết nối lại socket khi access token hết hạn. Mobile đã làm. Web phải có bản sửa `fe/lib/socket.ts` trong cùng đợt deploy.
- Backlog còn mở:
  - STORAGE-01: lưu trữ đám mây.
  - `OrdersModule` (chưa import vào app): `orders.service.ts` populate `studentId` không chọn trường, nên lộ cả `passwordHash`; `GET /orders/:id` không có `@Roles`. Phải sửa cả hai trước khi bật module.
  - Code chết: `payment-requests.service.ts` `getClassPaymentRequestById`.
  - Bộ đọc CSV cho nhập người dùng (hiện chỉ đọc được `.xlsx`).
  - Kiểm trùng phòng ở `check-conflict` và form tạo buổi. Luồng `cancel-and-makeup` đã kiểm phòng.
  - Index `classes.studentIds` cho kiểm trùng lịch học sinh khi số lớp lớn.
  - CSP cho web.
  - Tải ảnh đại diện có chữ ký từ BE (signed upload), sau đó tắt preset không ký. Cần `CLOUDINARY_API_SECRET`, chủ dự án quyết.
  - Chi nhánh: BE đã ghi `status` và `isActive` khớp nhau (bước C6b dọn dữ liệu cũ). Bỏ hẳn `isActive` khi không còn ai dùng app cũ.
  - Mobile: `expo-clipboard`, `expo-screen-capture`, cài cùng đợt build EAS.
  - Thu hồi phiên: socket đang mở chưa bị ngắt ngay khi bị thu hồi (chỉ kiểm lúc kết nối, tự hết theo hạn token).
  - Gợi ý đổi mật khẩu khi đăng nhập bằng mật khẩu cũ yếu (SEC-03 3.5, phần C).
  - BE-16: quy tắc chia lương.
  - Biên lai học phí cho phụ huynh.
  - Lint web (nhóm phong cách) sau khi nâng `eslint-config-next` 16.5.3: hàm gọi trước dòng khai báo, đồng bộ state trong effect, `Date.now()` khi render, 13 chỗ `window.location.href` đến `/payment` và `/admin/payments` (nên đổi sang `router.push`); cộng với `no-explicit-any` và `unused-vars` có từ trước. Bước lint của CI web đang để `continue-on-error: true` nên không làm đỏ CI; dọn xong thì bỏ cờ này.
  - `GET /branches` (công khai, cho màn đăng nhập) trả cả địa chỉ và số điện thoại của cơ sở. Màn đăng nhập chỉ cần `_id`, `name`, `status`: nên chỉ trả 3 trường này khi chưa đăng nhập.
  - Thông báo đẩy về bài tập vẫn hiện tiêu đề bài tập trên màn hình khoá. Nên đổi sang câu chung như các thông báo khác.
- e2e: toàn bộ xanh (933/933 tại e83eb23).
- Test chập chờn đã biết: `test/sessions-access.e2e-spec.ts` › "POST /sessions/bulk: admin => mọi buổi approved; GV => mọi buổi pending" từng đỏ 1 lần khi chạy cả bộ test lúc máy nặng. Chạy riêng file 12 lần và chạy lại cả bộ 2 lần đều xanh. Nếu gặp lại: chạy lại riêng file; đỏ lặp lại thì lưu toàn bộ output gửi BE.
- Script boot backend (`src/scripts/script-app-context.ts`) đặt `MONGO_AUTO_INDEX=false`, `MONGO_AUTO_CREATE=false`, `DISABLE_CRON=true` trước khi khởi động. **Không đặt các biến này trên Render**: `DISABLE_CRON=true` tắt quét điểm danh 15 phút/lần và việc đóng lớp hết hạn lúc 2 giờ sáng; `MONGO_AUTO_CREATE=false` làm backend không thử kết nối lại khi database chập chờn lúc khởi động.
- `npm run db:indexes -- --check` chỉ đọc: không tạo collection còn thiếu (trước đây có tạo collection trống). Khi tạo index thật, collection của model có index được tạo cùng index; model không có index nào (ví dụ Invoice, Goal) thì không tạo collection trống, backend tự tạo lúc khởi động hoặc lần ghi đầu tiên.
- `POST /notifications/notify-makeup` (body không có DTO) chỉ còn app mobile cũ gọi. Xoá khi không còn ai dùng app cũ.
