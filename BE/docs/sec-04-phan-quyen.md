# Báo cáo phân quyền SEC-04: kiểm tra IDOR và thiết kế bộ kiểm quyền dùng chung

> Trạng thái (23/12/2026): chủ dự án đã chốt chính sách ở mục 6.
> - (1) Đăng ký công khai: giữ form, tài khoản chờ admin duyệt.
> - (2) Liên kết phụ huynh–con: `childrenIds` + `childEmail`, bỏ ghép theo tên/SĐT.
> - (3) Giáo viên: danh sách tên trong chi nhánh, hồ sơ chi tiết chỉ học sinh lớp mình.
> - (4) Bảng xếp hạng cho HS/PH: top 20 trong lớp hoặc chi nhánh, chỉ tên và điểm TB (mặc định B).
>
> Đã làm (tab Bảo mật):
> - Đợt 0 phần SEC: G3-4, G3-5, G3-9, G3-V2.
> - Đợt 1 lõi: `common/authz`, `BranchAccessGuard`, gộp RolesGuard, `@AnyRole`, `test/route-inventory.e2e-spec.ts`. Payments đã dùng bộ kiểm quyền mới, kèm G4b-V2.
>
> Đã gỡ ở commit 10f901f (tab BE):
> - G4a-2: xoá route `GET /payment-requests/child/:studentId`.
> - G5a-4 (một phần): xoá route `POST /chat/test-message`. Phần "gửi tin cho bất kỳ ai" qua `POST /chat/messages` và WS `sendMessage`/`typing` vẫn còn, xử lý trong module chat của Đợt 2.
>
> Đợt 2, module bài nộp và bài tập (tab Bảo mật): đã xử lý G1-3, G1-4, G1-10, G1-11 (phần quyền), G1-14, G1-18 (phần quyền), G1-19, G1-23 (phần lớp). `GET /submissions/student/:studentId(/stats)` và `GET /submissions/:id` mở lại cho HS/PH. Còn lại: G1-11 chặn xoá khi đã có bài nộp, G1-18 bỏ email GV khi populate, G1-23 chỉ nhận file trong `/uploads` (SEC-05), G1-V1 unique index.
>
> Các module còn lại của Đợt 2 (classes, sessions, attendance, grades, assessments, documents, feedback, chat) do tab Bảo mật làm theo bảng route đã gửi phiên điều phối duyệt.

Phạm vi: backend NestJS ở `BE/src`. Bản này chỉ đọc mã nguồn, không sửa, tạo hay xoá file nào. Các lỗi trong báo cáo lấy từ dữ liệu đã kiểm chứng. Phần thiết kế ở mục 4 có đối chiếu với `utils/branch-id.ts`, `common/guards/*`, `auth/roles.guard.ts`, `users/schemas/user.schema.ts`, `classes/schemas/class.schema.ts` và `payments/payments.service.ts`.

---

## 1. Tóm tắt

- **Phạm vi đã rà:** 198 route HTTP/WS. Có 89 route mắc ít nhất một vấn đề. Còn 6 mục chưa rà: 2 cron, Swagger `/api/docs` và `/api/docs-json`, sự kiện WS `disconnect` và các sự kiện server tự đẩy xuống.
- **Kết quả:** 88 lỗi đã xác nhận, trong đó 0 critical, 29 high, 29 medium, 30 low. Thêm 1 mục chưa chắc, 0 mục bị bác.
- **Phân công:** SEC giữ 5 lỗi, tab BE giữ 83 lỗi.

**3 rủi ro lớn nhất:**

1. **Người ngoài cũng đọc được dữ liệu học sinh của mọi chi nhánh.** Ai trên internet cũng tự đăng ký được tài khoản học sinh đang hoạt động (G3-5). Rất nhiều route không kiểm vai trò hay quan hệ. Với tài khoản đó, họ đọc được điểm, chuyên cần, thời khoá biểu, danh sách lớp kèm email, và cả tài chính của mọi chi nhánh (G1-1, G2-4, G2-8, G2-9, G4b-1).
2. **Giáo viên ghi được dữ liệu ở lớp mình không dạy.** Cụ thể là tạo, sửa điểm, xoá bài tập, điểm danh, tạo và duyệt buổi học. Một giáo viên có thể làm cả lớp ở chi nhánh khác bị ghi vắng hàng loạt. Khi đó phụ huynh và admin nhận cảnh báo sai (G1-5 đến G1-11, G2-1, G2-2, G2-3, G2-V1).
3. **Tài khoản dễ bị chiếm.** Mọi tài khoản import dùng chung mật khẩu `123456789` và server không ép đổi (G3-3, G3-4). Ngoài ra, giáo viên nhận được `passwordHash` của phụ huynh qua danh bạ chat (G5a-1), nên có thể dò offline rồi đăng nhập thay. Thêm vào đó, ai cũng gửi được thông báo giả tới toàn hệ thống (G5b-2), mở đường cho lừa đảo học phí.

---

## 2. Ma trận phân quyền đề xuất

Quy ước: "lớp mình" là lớp có `class.teacherId` bằng giáo viên đó. "Con" là học sinh nằm trong tập con của phụ huynh (xem câu hỏi 6.2). Dấu (*n) là quyết định chính sách, ứng với câu hỏi n ở mục 6.

| Loại dữ liệu | Admin | Giáo viên | Học sinh | Phụ huynh |
|---|---|---|---|---|
| Hồ sơ người dùng | Đọc và ghi tất cả | Đọc: danh sách tên và mã trong chi nhánh; hồ sơ chi tiết chỉ của HS lớp mình và PH của các em (*3). Ghi: hồ sơ mình (tên, avatar) | Đọc và ghi hồ sơ mình. Không tự đổi SĐT dùng để ghép PH (*2) | Đọc hồ sơ mình và hồ sơ rút gọn của con (*2). Ghi hồ sơ mình |
| Lớp | Đọc và ghi tất cả, ghi danh | Đọc lớp mình, kèm danh sách HS đầy đủ. Không tạo hay sửa lớp | Đọc lớp mình học. Danh sách lớp chỉ hiện tên | Đọc lớp của con. Danh sách lớp chỉ hiện tên |
| Lịch và buổi học | Tất cả. Duyệt, huỷ, dời buổi | Đọc buổi lớp mình và lịch của mình. Tạo buổi `pending` cho lớp mình, không tạo ở quá khứ. Không tự duyệt hay huỷ | Đọc lịch mình | Đọc lịch của con |
| Điểm danh | Tất cả | Đọc và ghi buổi của lớp mình (buổi đã duyệt) | Đọc của mình | Đọc của con |
| Điểm, bài tập, bài nộp, đánh giá, mục tiêu | Tất cả | Đọc và ghi trong lớp mình. Bài tập do mình tạo hoặc thuộc lớp mình | Đọc điểm và bài nộp của mình, bài tập lớp mình. Nộp bài cho lớp mình. Ghi mục tiêu của mình | Đọc của con |
| Xếp hạng, leaderboard | Tất cả | Lớp mình hoặc chi nhánh mình | Theo (*4) | Theo (*4) |
| Tài liệu | Tất cả | Ghi tài liệu của mình và chỉ gắn vào lớp mình. Đọc tài liệu chung (community) và tài liệu lớp mình | Đọc community và tài liệu lớp mình | Code hiện chưa có route cho PH. Giữ nguyên |
| Học phí, thanh toán | Tất cả | Chỉ lương của mình (`payroll/my-payouts`, `confirm`) | Đọc và thanh toán của mình | Đọc và thanh toán cho con |
| Thông báo | Gửi cho bất kỳ ai, gửi toàn hệ thống | Đọc và xoá của mình. Chỉ gửi cho HS/PH lớp mình, có ghi người gửi | Đọc và xoá của mình. Gửi admin có ghi người gửi | Như HS |
| Chat | Nhắn bất kỳ ai | HS lớp mình và PH của các em | GV lớp mình | GV lớp của con |
| Phản hồi, đánh giá GV | Tất cả, quản lý đợt đánh giá | Chỉ xem tổng hợp ẩn danh của mình (hiện bình luận khi có từ 3 lượt trở lên) | Đánh giá GV lớp mình trong đợt đang mở, đúng lớp đó | Không có |
| Sự cố | Tất cả | Tạo và đọc của mình | Tạo và đọc của mình | Tạo và đọc của mình |
| Tài chính, chi phí, thống kê | Tất cả | Không có (trừ lương của mình) | Không có | Không có |
| Chi nhánh | Ghi | Đọc tên | Đọc tên | Đọc tên (danh sách đang công khai, dùng cho đăng ký) |
| Duyệt, mời, nhập | Toàn quyền. Import chỉ tạo vai trò HS/GV/PH | Không có | Chỉ đăng ký qua lời mời hoặc luồng chờ duyệt (*1) | Như HS (*1) |

---

## 3. Lỗi đã xác nhận

Cột "Cách sửa" nêu tên helper. Các helper này được định nghĩa ở mục 4.

### Critical: 0

Không lỗi nào được xếp critical. Tuy vậy, G3-5 cộng với các route thiếu `@Roles` khiến phần lớn lỗi high bên dưới khai thác được từ internet mà không cần tài khoản sẵn có.

### High: 29

| Mã | Route | Mô tả | Khai thác | Cách sửa | Chủ |
|---|---|---|---|---|---|
| G3-5 | POST /auth/register | Đăng ký công khai tạo HS `active` ở chi nhánh tuỳ chọn và trả token ngay | Người ngoài đăng ký, có token, rồi gọi mọi route chỉ cần đăng nhập | Bỏ route, hoặc tạo `pending` chờ duyệt, không cấp token, không nhận `branchId` (*1) | SEC |
| G4b-1 | GET /admin/finance/class-health | Thiếu `@Roles`. Ai đăng nhập cũng đọc được tài chính lớp của mọi chi nhánh | HS tự đăng ký đọc doanh thu, lãi, nợ toàn trung tâm | Đặt `@Roles(Admin)` ở cấp class `FinanceController` | BE |
| G1-1 | GET /grades/student/:studentId (+`/class/:classId`, `/stats`) | Đọc được điểm của HS bất kỳ | HS lấy id từ leaderboard rồi đọc điểm HS khác | `assertCanViewStudent` | BE |
| G1-2 | GET /assessments | Liệt kê đánh giá theo `studentId` hoặc `classId` bất kỳ | PH truyền `studentId` của HS chi nhánh khác | `assertCanViewStudent`, `assertCanTeachClass`. HS/PH dùng `studentScopeFilter` | BE |
| G1-3 | GET /submissions/student/:studentId (+`/stats`) | Đọc mọi bài nộp kèm `fileUrl` | HS tải bài làm của bạn qua `/uploads` | `assertCanViewStudent` | BE |
| G1-5 | PATCH /assessments/:id | GV sửa điểm của bất kỳ ai, chuyển bản ghi sang HS hoặc lớp khác | GV chi nhánh 1 đặt điểm 0 cho HS chi nhánh 2 | Chủ bản ghi hoặc `assertCanTeachClass(doc.classId)`. Update DTO bỏ `studentId`, `classId` | BE |
| G1-6 | POST /grades/manual | GV tạo điểm cho HS bất kỳ. `maxScore` không có trần, không xoá được | `maxScore=1e9` kéo điểm trung bình của HS về khoảng 0, vĩnh viễn | `assertCanTeachClass` + `assertStudentsInClass`, thêm `@Max` | BE |
| G1-7 | POST /grades/assignment | GV chấm bài bất kỳ. Người chấm trước khoá luôn GV thật | GV lạ chấm 1 điểm, GV thật bị báo "đã chấm" | `assignment.createdBy` hoặc `assertCanTeachClass(assignment.classId)` | BE |
| G1-8 | POST /assessments | GV tạo đánh giá cho HS hoặc lớp bất kỳ | Điểm giả hiện trên dashboard của PH | `assertCanTeachClass` + `assertStudentsInClass`, `@IsMongoId` | BE |
| G1-9 | POST /grades/sheets/:id/grade | Chủ bảng điểm ghi được điểm cho HS không thuộc lớp | Ghi điểm 0 cho HS chi nhánh khác | `assertCanTeachClass(sheet.classId)` + `assertStudentsInClass` | BE |
| G1-10 | PATCH /assignments/:id | GV sửa bài tập của GV khác (hạn nộp, điểm tối đa, lớp) | Dời hạn về quá khứ, mọi bài nộp thành nộp trễ | Lọc theo `createdBy` hoặc `assertCanTeachClass`, áp cho cả lớp đích | BE |
| G1-11 | DELETE /assignments/:id | GV xoá bài tập của GV khác, bài nộp và điểm thành mồ côi | Xoá bài, lần chấm sau đó lỗi 500 | Như G1-10. Chặn xoá khi đã có bài nộp | BE |
| G2-1 | POST /attendance, /attendance/timetable, PATCH /attendance/:id | GV điểm danh cho lớp và HS bất kỳ | Ghi vắng cho HS lớp khác, PH nhận cảnh báo sai | `canTeachSession` / `assertCanTeachClass` + `assertStudentsInClass` | BE |
| G2-2 | POST /attendance/timetable | GV tạo buổi APPROVED ở lớp bất kỳ, rồi cron tự ghi vắng cả lớp | Gửi `records:[]` với giờ bắt đầu cách đây khoảng 100 phút: cả lớp bị ghi vắng, PH và admin bị báo | `assertCanTeachClass` trước khi tạo buổi. Chỉ nhận slot có trong lịch | BE |
| G2-V1 | POST /sessions, /attendance/timetable, PATCH /sessions/:id | GV dựng vắng giả cho cả lớp vào ngày quá khứ | Tạo buổi quá khứ, sau đó một lần GET statistics tự ghi vắng | `assertCanTeachClass`. Cấm GV tạo buổi quá khứ. Auto-absent chỉ áp cho buổi APPROVED | BE |
| G2-3 | PATCH /sessions/:id | GV duyệt, huỷ, dời, chuyển buổi bất kỳ | Huỷ buổi của GV khác, hoặc tự duyệt buổi của mình | `assertCanTeachClass`. DTO của GV bỏ `status`, `approvedBy`, `classId`, `teacherId` | BE |
| G2-11 | POST /sessions (+`/bulk`) | GV tạo buổi cho lớp bất kỳ và gán GV bất kỳ | Buổi giả hiện trong lịch của HS lớp khác | `assertCanTeachClass`, ép `teacherId = actor.id` | BE |
| G2-4 | GET /attendance?studentId=, /statistics, /streak | Đọc chuyên cần của HS bất kỳ | PH đọc lịch sử vắng của HS khác | `assertCanViewStudent`. HS mặc định chỉ xem của mình | BE |
| G2-5 | GET /attendance?sessionId=, /attendance/session/:id | Đọc điểm danh cả buổi kèm email | HS lấy id buổi từ GET /sessions | `assertClassMember`. HS/PH chỉ thấy bản ghi của mình hoặc của con | BE |
| G2-7 | GET /classes?studentId= | Xem lớp của HS bất kỳ kèm email cả lớp | PH xem lớp của HS khác và email các bạn | `assertCanViewStudent` | BE |
| G2-8 | GET /classes/:id | Đọc lớp bất kỳ kèm danh sách HS và email | HS xuất được danh bạ toàn trung tâm | `assertClassMember`. HS/PH chỉ populate tên | BE |
| G2-9 | GET /sessions/student/:studentId | Đọc thời khoá biểu của HS bất kỳ | Biết giờ và nơi một trẻ vị thành niên có mặt | `assertCanViewStudent` | BE |
| G3-1 | GET /users/parent/:parentId/children (+ PATCH /users/me/profile) | Ghép con theo tên (dạng regex) và SĐT, đều do PH tự sửa được | PH đổi tên thành `.*` và nhận hồ sơ mọi HS | `getChildIds` (chỉ dùng `childrenIds` và `childEmail` do admin đặt). Cần thêm endpoint admin để liên kết (*2) | BE |
| G3-3 | POST /imports/users | Mọi tài khoản import có mật khẩu `123456789` và ở trạng thái `active` | Đăng nhập bằng email của HS khác + `123456789` | Sinh mật khẩu ngẫu nhiên cho từng người. Chạy job ép đổi cho tài khoản còn hash cũ | BE |
| G4a-1 | GET /payment-requests/:id | Đọc yêu cầu thanh toán bất kỳ. Id cùng đợt nằm liền nhau | HS dò id ±n để xem học phí và loại học bổng của bạn | Admin hoặc `canViewStudent(req.studentId)`, trả 404. Không client nào gọi, có thể xoá | BE |
| G4a-2 | GET /payment-requests/child/:studentId | PH đọc yêu cầu thanh toán của HS bất kỳ | PH lấy id các bạn của con qua `/classes` | `assertParentOf`, hoặc xoá route | BE |
| G5a-1 | GET /chat/available-users | Trả nguyên document PH, có cả `passwordHash` | GV dò hash offline tìm PH còn `123456789` rồi đăng nhập thay | `.select('_id name role')` + lọc `role:'parent'`. Đặt `select:false` cho `passwordHash` | BE |
| G5b-1 | PATCH /notifications/:id/read, DELETE /notifications/:id | Đọc, đánh dấu đã đọc, xoá thông báo của người khác | HS dò id ±n để đọc thông báo lương của GV | Lọc `{_id, userId: actor.id}` (theo cách `assertOwner`) | BE |
| G5b-2 | POST /notifications | Ai cũng gửi được thông báo giả, kể cả gửi toàn hệ thống | HS gửi "chuyển học phí vào STK…" tới mọi người | Admin, hoặc GV gửi cho HS/PH lớp mình (`isTeacherOfStudent`). Lưu `senderId` | BE |

### Medium: 29

| Mã | Route | Mô tả | Khai thác | Cách sửa | Chủ |
|---|---|---|---|---|---|
| G3-4 | POST /auth/change-password (+ mọi route JWT) | Server không ép `mustChangePassword`. Đổi mật khẩu không cần mật khẩu cũ | Ai cầm token một lúc là chiếm được tài khoản vĩnh viễn | Chặn mọi route trừ change-password khi cờ còn bật. Dùng `ChangePasswordDto` | SEC |
| G3-V2 | POST /auth/register | Chiếm trước email hoặc SĐT của HS trước khi admin import | PH thật trả học phí vào tài khoản của kẻ tấn công | Như G3-5, thêm xác minh email. Import báo các dòng trùng để xử lý tay | SEC |
| G1-4 | GET /submissions/:id | Đọc bài nộp kèm email chủ bài | Lấy id từ G1-3 | Sau khi load: chủ bài, `isParentOf`, hoặc `canTeachClass`. Nếu không thì 404 | BE |
| G1-12 | GET /grades/sheets/:id | GV đọc bảng điểm của GV khác kèm email | Id bị lộ qua G1-1 | `createdBy` hoặc `assertCanTeachClass(sheet.classId)` | BE |
| G1-13 | GET /grades/assignment/:assignmentId | GV đọc mọi điểm của một bài bất kỳ | Id lấy từ G1-18 | `assertCanTeachClass(assignment.classId)` | BE |
| G1-14 | GET /submissions/assignment/:assignmentId | GV đọc mọi bài nộp và tải được file | Id lấy từ G1-18 | Như G1-13 | BE |
| G1-15 | GET /grades/leaderboard | Không ép chi nhánh, `limit` không có trần, chạy N+1 truy vấn | `limit=100000` trả id, điểm TB, chuyên cần của mọi HS và gây tải DB | `effectiveBranchId`. Có `classId` thì `assertClassMember`. `@Max(50)`, dùng aggregate (*4) | BE |
| G1-16 | GET /grades/leaderboard/teacher | Nhận `branchId`/`classId` của nơi khác | GV xem xếp hạng chi nhánh khác | Ép `branchId`, gọi `getTeacherLeaderboard` | BE |
| G1-17 | GET /grades/class/:classId/ranking (+`/rank`) | Xem xếp hạng của lớp bất kỳ | HS xem điểm TB cả một lớp khác | `assertClassMember`. `/rank` thêm `assertCanViewStudent` (*4) | BE |
| G1-18 | GET /assignments/class/:classId, /assignments/:id | Xem bài tập của lớp bất kỳ kèm email GV | PH lấy id bài để mở đường cho G1-13, G1-14, G1-23 | `assertClassMember`, chỉ populate tên | BE |
| G1-19 | POST /assignments | GV tạo bài tập ở lớp mình không dạy | Sau đó tự chấm bài nộp (G1-7) | `assertCanTeachClass` | BE |
| G1-20 | GET /goals | GV nhận mục tiêu của mọi HS ở mọi chi nhánh | Chỉ cần gọi GET /goals | `studentScopeFilter` | BE |
| G2-6 | GET /attendance/by-class-date | GV đọc điểm danh của lớp bất kỳ | Truyền `classId` của chi nhánh khác | `assertCanTeachClass` | BE |
| G2-10 | GET /sessions, /sessions/:id, /schedule, /teacher/:teacherId | Không giới hạn phạm vi, lộ id HS và email GV | Bước dò id để khai thác G2-4/5/7/8/9 | Danh sách không tham số chỉ cho admin. Dùng `classScopeFilter`, `effectiveBranchId`, bỏ populate email | BE |
| G2-13 | GET /attendance (các biến thể), /statistics, /streak | Route GET tự ghi vắng, áp cả cho buổi `pending` | HS gọi statistics là sinh vắng giả cho buổi chưa duyệt | Bỏ việc ghi khỏi GET. Chỉ áp cho buổi APPROVED | BE |
| G3-2 | GET /users/:id | GV đọc hồ sơ đầy đủ của bất kỳ ai | GV đọc hồ sơ HS chi nhánh khác hoặc của admin | `userScopeFilter` (sameBranch + isTeacherOfStudent), trả bản rút gọn (*3) | BE |
| G3-6 | GET /users | GV thấy toàn bộ người dùng chi nhánh kèm thông tin cá nhân. GV không có `branchId` thì thấy cả hệ thống | GV chưa gắn chi nhánh gọi `?role=student` | `effectiveBranchId` (403 nếu rỗng), `userScopeFilter`, giảm trường trả về (*3) | BE |
| G3-7 | GET /users/parent/:parentId/children | Ghép mã PHxxxx với HSxxxx theo số thứ tự | PH thấy hồ sơ của HS không liên quan | Bỏ heuristic này, dùng `getChildIds` (*2) | BE |
| G3-V1 | PATCH /users/me/profile | Body không qua kiểm tra, tự đặt SĐT hoặc tên tuỳ ý | PH đặt SĐT trùng `parentPhone` của HS khác, nhận thông báo chuyển lớp của em đó | DTO class. Không cho sửa SĐT dùng để ghép. Bỏ ghép theo SĐT và tên (*2) | BE |
| G5a-2 | GET /documents/:id/file (+`/:id`, PATCH `/:id/download`) | Không kiểm chế độ hiển thị hay lớp | HS có id là tải được tài liệu của lớp khác | `assertClassMember` khi tài liệu không phải community, hoặc là chủ. Nếu không thì 404 | BE |
| G5a-3 | GET /documents/class/:classId | GV liệt kê tài liệu của lớp bất kỳ | Id lớp lộ qua tài liệu community | `assertCanTeachClass` | BE |
| G5a-4 | POST /chat/messages (+ WS sendMessage, typing, test-message) | Gửi tin cho bất kỳ ai | HS nhắn tin quấy rối HS chi nhánh khác | `canContact` trong `ChatService.send`. Xoá test-message | BE |
| G5a-5 | WS connection | Phát `userOnline`/`userOffline` kèm id và tên tới mọi socket | HS thu thập id, tên, giờ online của cả trung tâm | Chỉ phát tới danh bạ của người đó (`canContact`) | BE |
| G5a-6 | POST /documents (+`/upload`, PATCH `/:id`) | GV gắn tài liệu vào lớp hoặc chi nhánh bất kỳ | Gửi PDF "thông báo học phí" giả tới HS lớp khác | `assertCanTeachClass` cho mọi `classIds`. Server tự suy ra `branchId` | BE |
| G5b-3 | DELETE /notifications, PATCH /notifications/read-all | Xoá hoặc đánh dấu đã đọc thông báo chung của mọi người | HS xoá hết thông báo chung của toàn trung tâm | Chỉ tác động `{userId: actor.id}`. Lưu trạng thái đọc riêng cho từng người | BE |
| G5b-4 | GET /incidents/:id | Đọc sự cố của người khác kèm email và SĐT | HS dò id lân cận | `{_id, reporterId: actor.id}` cho người không phải admin, nếu không thì 404 | BE |
| G5b-5 | POST /notifications/notify-admin | Gửi nội dung tuỳ ý tới mọi admin, không ghi người gửi | PH giả tin "đã chuyển 5 triệu, vui lòng duyệt" | Lưu `senderId`/`senderRole`, giới hạn danh sách `type`, thêm rate limit | BE |
| G5b-6 | POST /feedback | `classId`/`period` không bị ràng vào lớp hợp lệ, nên spam đánh giá được | HS đổi `classId` ngẫu nhiên để chấm 1 sao nhiều lần | `classId` phải nằm trong các lớp hợp lệ (`isStudentInClass`). Đợt đánh giá phải phủ lớp đó. Unique index | BE |
| G5b-V1 | POST /feedback | Gắn đánh giá vào lớp của GV khác | Kéo điểm thống kê lớp X của GV U xuống | Như G5b-6. Thống kê lọc theo `teacherId` của lớp | BE |

### Low: 30

| Mã | Route | Mô tả | Khai thác | Cách sửa | Chủ |
|---|---|---|---|---|---|
| G3-9 | POST /auth/register (+ by-invite) | Lộ email hoặc SĐT đã có tài khoản | Dò email làm danh sách để thử mật khẩu `123456789` | Phản hồi chung chung, hoặc bỏ route (G3-5) | SEC |
| G4b-V2 | GET /payments/payos/return | Route công khai trả lời được trạng thái giao dịch, và gọi PayOS mỗi lần | Đoán `orderCode` để biết `paymentId` và trạng thái | Bỏ `paymentId` khỏi redirect hoặc ký HMAC. Throttle riêng cho route. *Dữ liệu gốc ghi BE; chuyển cho SEC vì nằm trong `payments`* | SEC |
| G1-21 | PATCH /goals/:id | HS chuyển mục tiêu của mình sang HS khác | Đẩy nội dung tuỳ ý vào danh sách mục tiêu của bạn | `OmitType(..., ['studentId'])` | BE |
| G1-22 | POST/PATCH /goals | GV tạo hoặc sửa mục tiêu của HS bất kỳ | GV sửa tiến độ của HS lớp khác | `isTeacherOfStudent` | BE |
| G1-23 | POST /submissions | HS nộp bài cho lớp mình không học, kèm URL ngoài | Link độc nằm trong danh sách bài nộp của GV | `assertStudentsInClass([actor.id], cls)`. Chỉ nhận file trong `/uploads` | BE |
| G1-V1 | POST /submissions, POST /grades/assignment | Kiểm tra rồi mới chèn, không có unique index, nên bị trùng | Gửi 2 request song song | Unique index, bắt lỗi trùng khoá rồi trả 409 | BE |
| G2-12 | POST /sessions/check-conflict | GV đọc lịch của GV khác | Truyền `teacherId=U` | Ép `teacherId = actor.id` | BE |
| G2-14 | POST/PATCH /classes, /classes/:id/students(/bulk) | Admin ghi danh không kiểm vai trò hay chi nhánh | Admin lỡ thêm tài khoản PH vào `studentIds` | Kiểm `role`, DTO `@IsMongoId({each:true})` | BE |
| G2-15 | GET /classes | HS thấy email của bạn cùng lớp | Gom email cả lớp | Chỉ populate tên | BE |
| G2-V2 | DELETE /classes/:id/students/:studentId (+ add) | `$pull` theo ObjectId không gỡ được id lưu dạng chuỗi | HS đã bị gỡ vẫn bị ghi vắng và vẫn qua kiểm tra thành viên | Chạy `normalize-refs`. `$pull` với `$in: idVariants(id)` | BE |
| G3-8 | POST /auth/register/by-invite | Việc dùng token mời không nguyên tử | Một token tạo ra nhiều tài khoản `pending` | `findOneAndUpdate` nguyên tử | BE |
| G3-V3 | POST /imports/users | Import chấp nhận `role=admin` | Tạo admin `active` với `123456789` | `@IsIn([student, teacher, parent])` | BE |
| G4a-3 | GET /orders/:id (module chưa mount) | populate làm lộ `passwordHash` | Lộ ngay khi module được bật | Xoá module `orders` | BE |
| G4a-4 | DELETE /orders/:id (chưa mount) | HS huỷ được đơn của HS khác | Lộ ngay khi module được bật | Xoá module, hoặc `assertOwner` | BE |
| G4a-5 | POST /orders (chưa mount) | So chuỗi với ObjectId nên luôn sai. PH/admin tạo đơn dưới id của chính mình | Hiện chưa khai thác được | `sameId` | BE |
| G4a-V1 | GET /payment-requests/my-children, /tuition/my-children | Có 3 cách ghép con khác nhau. Tuition đọc một field không tồn tại | Hiện chặn nhầm (fail closed) | Gộp về `policy.getChildIds` | BE |
| G4b-2 | POST /admin/finance/payroll/payout | Body không qua kiểm tra. Ghi đè được payout GV đã xác nhận | Chỉ admin. Mất vết số tiền GV đã xác nhận | DTO. Không cập nhật bản ghi CONFIRMED | BE |
| G4b-3 | GET /admin/stats/overview | Chuyên cần và điểm TB không lọc theo chi nhánh | Chỉ admin. Số liệu bị trộn giữa các chi nhánh | Truyền `branchId` vào pipeline | BE |
| G4b-4 | DELETE /admin/finance/expenses/:id | Xoá cứng, không để lại vết | Chỉ admin | Xoá mềm, hoặc ghi audit | BE |
| G4b-V1 | finance, admin-stats (4 route) | Lọc bằng ObjectId cố định nên bỏ sót id dạng chuỗi | Chỉ admin. Báo cáo theo chi nhánh bị thiếu | `idVariants`/`branchIdVariants` | BE |
| G5a-7 | WS gateway | Bỏ qua ValidationPipe và ThrottlerGuard. Không kiểm lại người dùng sau khi kết nối | Spam tin khoảng 1MB không giới hạn | `@UsePipes`, throttler cho WS, kiểm `status`, hết hạn token | BE |
| G5a-8 | GET /documents/:id/file | Đường dẫn file lấy từ `fileUrl` do client gửi. Giữ đuôi file. File đã xoá vẫn còn trên đĩa | Trên Windows đọc được file ngoài thư mục `uploads` | Dùng `basename` + kiểm prefix. Lưu tên file do server sinh. Xoá file khi xoá bản ghi | BE |
| G5a-9 | GET /documents/community (+ for-student, `/:id`) | Lộ email GV của mọi chi nhánh | Có danh sách đích để đoán mật khẩu | Chỉ populate tên | BE |
| G5a-10 | GET /documents/:id/file?token= | Client nhét access token vào URL. API không nhận nên tải lỗi, đồng thời lộ token | Token nằm trong lịch sử trình duyệt và log | Tải bằng header (blob), hoặc cấp token ký riêng cho 1 tài liệu. Cần sửa cả FE và mobile | BE |
| G5a-V1 | WS sendMessage / POST /chat/messages | Dùng để tra id ra tên và vai trò | Gửi tin "." để tra danh tính | `canContact` (như G5a-4) | BE |
| G5b-7 | GET /feedback/periods(/active) | HS xem đợt đánh giá của mọi chi nhánh kèm email GV | Thu email GV | Lọc theo lớp của HS. Bỏ email | BE |
| G5b-8 | GET /feedback/my-ratings | GV có thể suy ra ai đã đánh giá | Ghép tên lớp và thời điểm gửi | Chỉ trả tổng hợp theo lớp, ngưỡng tối thiểu 3 | BE |
| G5b-10 | POST /incidents | `attachments` không được kiểm | Gửi URL tuỳ ý cho admin mở | `@IsString({each})`, `@ArrayMaxSize`, chỉ nhận đường dẫn `/uploads` | BE |
| G5b-11 | POST /notifications/notify-makeup | Body kiểu `any` | Chỉ admin | DTO | BE |
| G5b-V2 | GET /feedback/my-ratings | `_id` và `createdAt` lộ thời điểm gửi | Suy ra người gửi | Bỏ `_id` và `createdAt`, xáo thứ tự | BE |

### Mục chưa chắc và chỗ chưa rà

| Mục | Cần kiểm thêm |
|---|---|
| G5b-9: kiểm tư cách đánh giá chỉ khớp ObjectId | Truy vấn `classes` tìm `teacherId`/`studentIds` có `$type:'string'`. Nếu còn bản ghi như vậy, HS hợp lệ sẽ bị 403. Lỗi này chặn nhầm, không mở thêm quyền |
| G2-V2, G4b-V1 | Production đã chạy `npm run db:normalize-refs -- --apply` chưa |
| G2-11 (`/sessions/bulk`) | Chưa chạy thử để xác nhận request luôn bị 400 |
| G4a-V1 | `GET /tuition/my` có ném `StrictPopulateError` không (populate `classId` trên Invoice) |
| G3-1 (biến thể theo SĐT) | Unique index của `phone` đã được build ở production chưa (`autoIndex` đang tắt) |
| G5b-10 | Giao diện admin hiển thị `attachments` theo cách nào |
| Route chưa rà | 2 cron (`attendance-scan`, `handleExpiredClasses`, không nhận input của người dùng). Swagger `/api/docs` và `/api/docs-json`: kiểm `NODE_ENV`/`ENABLE_SWAGGER` trên Render. WS `disconnect`. Các sự kiện server tự đẩy (`newMessage`, `paymentStatusUpdated`…): xác nhận socket chỉ được join phòng `user_<id của chính mình>` |

---

## 4. Thiết kế SEC-04: bộ kiểm quyền dùng chung

### (a) Chuẩn hoá id: `common/authz/id.util.ts`

Đã có `sameId` ở `utils/branch-id.ts`, nhưng hàm này dùng `String(a) === String(b)`. Với hai document lean đã populate, cả hai đều thành chuỗi `"[object Object]"`, nên hai object khác nhau vẫn bị coi là bằng nhau (lỗi mở thêm quyền). Hiện chưa module nào gọi hàm này, nên thay thế an toàn.

```ts
import { Types } from 'mongoose';
const HEX24 = /^[0-9a-f]{24}$/i;

/** Đổi string | ObjectId | document populate/lean về chuỗi id; null nếu không xác định được. */
export function toIdString(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'string') { const s = v.trim(); return s ? (HEX24.test(s) ? s.toLowerCase() : s) : null; }
  if (v instanceof Types.ObjectId) return v.toHexString();            // phải kiểm TRƯỚC _id: ObjectId của Mongoose có getter _id trả chính nó
  if (typeof v === 'object') {
    const o = v as { toHexString?: () => string; _id?: unknown };
    if (typeof o.toHexString === 'function') return o.toHexString().toLowerCase();  // bson từ bản driver khác
    if ('_id' in o && o._id !== v) return toIdString(o._id);           // document đã populate hoặc lean
  }
  return null;                                                         // không bao giờ dùng String(object)
}
export function sameId(a: unknown, b: unknown): boolean;               // cả 2 khác null và bằng nhau
export function idIn(list: Iterable<unknown> | null | undefined, id: unknown): boolean;
export function toIdSet(list: Iterable<unknown> | null | undefined): Set<string>;
/** Cho truy vấn khớp cả 2 kiểu lưu: { field: { $in: idVariants(x) } }. Rỗng nếu id không hợp lệ. */
export function idVariants(id: unknown): Array<string | Types.ObjectId>;
```

`utils/branch-id.ts` đổi thành re-export: `export { sameId } from '../common/authz/id.util'`, và `branchIdVariants` gọi `idVariants`. Đây là sửa một dòng, cần báo tab BE.

### (b) `Actor` và `AccessPolicyService`

```ts
// common/authz/actor.ts
export interface Actor {
  readonly id: string;
  readonly role: UserRole;
  readonly branchId: string | null;
  readonly childrenIds: readonly string[];   // users.childrenIds (string[])
  readonly childEmail: string | null;        // users.childEmail, đã lowercase + trim
}
export function toActor(u: Pick<UserDocument, '_id' | 'role' | 'branchId' | 'childrenIds' | 'childEmail'>): Actor;
/** Tạo Actor 1 lần cho mỗi request, nhớ trên req[ACTOR_KEY] (Symbol). */
export const CurrentActor: () => ParameterDecorator;

// common/authz/access-policy.service.ts
export type ClassLite = { _id: unknown; teacherId?: unknown; studentIds?: unknown[]; branchId?: unknown; status?: string };
export type ClassRef = string | Types.ObjectId | ClassLite;   // nếu truyền doc đã load thì không truy vấn lại

@Injectable()
export class AccessPolicyService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    @InjectModel(ClassEntity.name) private readonly classes: Model<ClassDocument>,
  ) {}

  // Đồng bộ, không truy vấn DB
  isAdmin(a: Actor): boolean;
  isSelf(a: Actor, userId: unknown): boolean;
  sameBranch(a: Actor, branchId: unknown): boolean;                      // admin luôn true
  effectiveBranchId(a: Actor, requested?: unknown): string | undefined;  // admin: requested ('ALL' -> undefined); người khác: a.branchId, ném 403 nếu rỗng

  // Quan hệ (có cache, xem mục c)
  getChildIds(a: Actor): Promise<ReadonlySet<string>>;
  getTaughtClassIds(a: Actor): Promise<ReadonlySet<string>>;
  getTaughtStudentIds(a: Actor): Promise<ReadonlySet<string>>;
  getEnrolledClassIds(studentId: unknown, a: Actor): Promise<ReadonlySet<string>>;
  isParentOf(a: Actor, studentId: unknown): Promise<boolean>;
  isTeacherOfClass(a: Actor, cls: ClassRef): Promise<boolean>;
  isStudentInClass(studentId: unknown, cls: ClassRef, a: Actor): Promise<boolean>;
  isTeacherOfStudent(a: Actor, studentId: unknown): Promise<boolean>;
  canViewStudent(a: Actor, studentId: unknown): Promise<boolean>;   // admin | self | parent | teacher
  canTeachClass(a: Actor, cls: ClassRef): Promise<boolean>;         // admin | GV của lớp
  canTeachSession(a: Actor, s: { teacherId?: unknown; classId: unknown }): Promise<boolean>; // thêm session.teacherId (GV dạy thay)
  isClassMember(a: Actor, cls: ClassRef): Promise<boolean>;        // admin | GV | HS trong lớp | PH có con trong lớp
  canContact(a: Actor, otherUserId: unknown): Promise<boolean>;    // luật danh bạ chat

  // assert*: không đạt thì NotFoundException('Không tìm thấy dữ liệu'), trừ assertSameBranch
  assertCanViewStudent(a: Actor, studentId: unknown): Promise<void>;
  assertParentOf(a: Actor, studentId: unknown): Promise<void>;
  assertCanTeachClass(a: Actor, cls: ClassRef): Promise<ClassLite>;   // trả lớp đã load để dùng tiếp
  assertClassMember(a: Actor, cls: ClassRef): Promise<ClassLite>;
  assertStudentsInClass(studentIds: unknown[], cls: ClassRef, a: Actor): Promise<void>;
  assertOwner(a: Actor, ownerId: unknown): void;                      // admin cũng qua
  assertSameBranch(a: Actor, branchId: unknown): void;                // 403, vì danh sách chi nhánh vốn công khai

  // Bộ lọc Mongo cho route trả danh sách
  studentScopeFilter(a: Actor, field?: string): Promise<FilterQuery<unknown>>; // admin {}; HS {f:$in self}; PH {f:$in con}; GV {f:$in HS lớp mình}; tập rỗng -> {f:{$in:[]}}
  classScopeFilter(a: Actor): Promise<FilterQuery<ClassDocument>>;            // GV {teacherId:$in idVariants}; HS {studentIds:$in}; PH {studentIds:$in con}
  userScopeFilter(a: Actor): Promise<FilterQuery<UserDocument>>;              // GV: theo (*3); HS/PH: chỉ mình và con

  invalidate(a: Actor): void;   // gọi sau khi chính request đó đổi ghi danh hoặc liên kết
}
```

**Nguồn dữ liệu và chỗ dùng:**

| Hàm | Nguồn dữ liệu | Dùng cho lỗi |
|---|---|---|
| `getChildIds` / `isParentOf` / `assertParentOf` | `users.childrenIds` (String) cộng `User.findOne({ email: childEmail, role: 'student' })` (email đã lowercase) | G1-1/2/3/4/17, G2-4/5/7/9, G3-1, G3-7, G4a-1/2/V1, và payments (thay `PaymentsService.getChildIdsOfParent`) |
| `getTaughtClassIds` / `isTeacherOfClass` / `canTeachClass` / `assertCanTeachClass` | `classes.find({ teacherId: { $in: idVariants(a.id) } }, '_id')` | G1-5…14, G1-19, G2-1/2/3/6/11/V1, G5a-3/6 |
| `canTeachSession` | `session.teacherId` cộng lớp của buổi | G2-1, G2-3 |
| `isStudentInClass` / `assertStudentsInClass` | `class.studentIds` (so bằng `idIn`) | G1-6/8/9/23, G2-1 |
| `getTaughtStudentIds` / `isTeacherOfStudent` | Gộp `studentIds` của các lớp mình dạy | G1-1/2/3, G1-20/22, G3-2/6, G5b-2 |
| `isClassMember` / `assertClassMember` | Lớp cộng `getChildIds` | G1-17/18, G2-5/8/10, G5a-2 |
| `canContact` | Luật hiện có trong `ChatService.getAvailableUsers` chuyển sang đây (admin luôn qua) | G5a-4/5/V1 |
| `effectiveBranchId` / `sameBranch` | `users.branchId` (String) | G1-15/16, G2-10, G3-2/6, G5b-7 |
| `assertOwner` | Field chủ sở hữu của tài nguyên (`userId`, `reporterId`, `createdBy`, `studentId`) | G5b-1/3/4, G1-21, G4a-4 |

Nguyên tắc: policy chỉ biết **User** và **Class**. Việc tra từ tài nguyên ra lớp (session → class, assignment → class, submission → assignment → class, sheet → class) đặt trong service của từng module, rồi truyền `ClassRef` vào policy. Nhờ vậy AuthzModule không phụ thuộc vào module nghiệp vụ, và ranh giới SEC/BE rõ ràng. Mọi truy vấn quan hệ dùng `$in: idVariants(...)` để khớp cả dữ liệu cũ lưu dạng chuỗi.

### (c) Cache theo request

- Dùng `private readonly cache = new WeakMap<Actor, { childIds?: Promise<Set<string>>; taughtClassIds?: Promise<Set<string>>; taughtStudentIds?: Promise<Set<string>>; classes: Map<string, Promise<ClassLite | null>> }>()`. Lưu **Promise** thay vì kết quả để các lời gọi song song dùng chung một truy vấn.
- Với HTTP, `@CurrentActor()` tạo Actor một lần cho mỗi request, nên cache sống đúng một request và GC tự dọn.
- Với WS, gọi `toActor(client.user)` trong **mỗi event** để có cache mới. `client.user` sống suốt phiên socket, nếu dùng làm khoá thì cache sẽ cũ. Cron không đi qua policy.
- Không dùng provider `Scope.REQUEST`: scope này lan ngược lên mọi service inject nó, làm chúng thành request-scoped, chậm hơn và hỏng với cron/gateway singleton. Nếu sau này cần thêm ngữ cảnh khác thì cân nhắc `nestjs-cls` (AsyncLocalStorage).

### (d) Sửa `BranchAccessGuard`

Lỗi hiện tại:

- So sánh bằng `!==` khi chưa chuẩn hoá.
- Người không có `branchId` vẫn đi qua.
- `?branchId=a&branchId=b` (mảng) qua được kiểm tra.
- Guard không ép giá trị chi nhánh cho service.

Sửa như sau:

```ts
canActivate(ctx: ExecutionContext): boolean {
  if (ctx.getType() !== 'http' || this.skip(ctx)) return true;
  const req = ctx.switchToHttp().getRequest<RequestWithUser & { authzBranchId?: string }>();
  if (!req.user) throw new UnauthorizedException();          // guard phải đứng SAU JwtAuthGuard
  if (req.user.role === UserRole.Admin) return true;
  const own = toIdString(req.user.branchId);
  if (!own) throw new ForbiddenException('Tài khoản chưa gắn chi nhánh');
  for (const v of [req.params?.branchId, req.query?.branchId, req.body?.branchId]) {
    if (v === undefined || v === '') continue;
    if (typeof v !== 'string' || !sameId(v, own)) throw new ForbiddenException('Không có quyền với chi nhánh này'); // 'ALL' cũng bị chặn
  }
  req.authzBranchId = own;   // không gán lại req.query: ở Express 5 (Nest 11) req.query là getter
  return true;
}
```

Service lấy chi nhánh qua `policy.effectiveBranchId(actor, query.branchId)`, không đọc thẳng query.

**Không gắn global**, vì 3 lý do:

1. APP_GUARD chạy trước `JwtAuthGuard` của controller, lúc đó `req.user` chưa có. Mọi route sẽ bị 401/403, kể cả route công khai.
2. Guard chỉ nhìn key `branchId`, trong khi phần lớn lỗi đến từ `classId`, `studentId` và `:id`. Gắn global sẽ tạo cảm giác an toàn giả.
3. Finance dùng giá trị `'ALL'`.

Chỉ gắn ở cấp class, sau `JwtAuthGuard` và `RolesGuard`, cho các controller nhận `branchId`: grades (leaderboard), users, sessions (schedule), feedback (periods), documents.

### (e) Gộp 2 RolesGuard

- Hiện có 6 file import `auth/roles.guard` và 19 file import `common/guards/roles.guard`. Bản trong `auth/` trả 403 khi danh sách vai trò rỗng và lỗi 500 khi thiếu user.
- **Bước 1 (SEC):** giữ bản trong `common/` làm chuẩn. `auth/roles.guard.ts` và `auth/roles.decorator.ts` chỉ còn re-export. Sửa import ở 6 file rồi xoá 2 file đó.
- **Bước 2:** thêm `@AnyRole()` (`common/decorators/any-role.decorator.ts`) để đánh dấu route cố ý mở cho mọi người đã đăng nhập. Thêm test liệt kê route (dùng `DiscoveryService` + `Reflector`): test fail nếu một handler sau `JwtAuthGuard` không có `@Roles` hoặc `@AnyRole`.
- **Bước 3, sau khi mọi route đã được đánh dấu:** đổi `RolesGuard` sang chặn mặc định (không có metadata thì 403). Đặt quy ước luôn có `@Roles` ở cấp class. G4b-1 xảy ra chính vì thiếu `@Roles` ở cấp class.

### (f) Vị trí file và cách import

```
BE/src/common/authz/
  index.ts                     // barrel: export * từ các file dưới
  id.util.ts  (+ id.util.spec.ts)
  actor.ts                     // Actor, toActor, CurrentActor
  access-policy.service.ts (+ access-policy.service.spec.ts)
  authz.module.ts              // @Global(); MongooseModule.forFeature([User, ClassEntity]); providers/exports: AccessPolicyService
BE/src/common/guards/branch-access.guard.ts   // sửa theo (d)
BE/src/common/guards/roles.guard.ts           // bản chuẩn
BE/src/common/decorators/any-role.decorator.ts
BE/test/authz/fixture.ts                      // dựng dữ liệu mẫu dùng chung cho e2e IDOR
```

- `AppModule` import `AuthzModule` một lần. Module nghiệp vụ không cần import, chỉ inject `constructor(private readonly authz: AccessPolicyService)` và dùng `@CurrentActor() actor: Actor` ở controller.
- AuthzModule chỉ đăng ký schema, không import `UsersModule` hay `ClassesModule`, nên không có phụ thuộc vòng.

**Quy ước đi kèm cho tab BE (ngoài phần lõi):**

- Không dùng `@Body()` với kiểu inline hoặc `any`, vì ValidationPipe bỏ qua (G3-V1, G4b-2, G5a-4, G5b-11).
- Update DTO phải `OmitType` các field quan hệ (`studentId`, `classId`, `teacherId`, `status`).
- Populate người dùng chỉ lấy `'name'`, trừ khi caller là admin.

### (g) Chiến lược test

- **Unit `id.util`:** chuỗi hex hoa và thường, `ObjectId`, document populate, document lean, `null`, hai object lạ (phải ra `false`), và trường hợp đệ quy getter `_id` của ObjectId.
- **Unit `AccessPolicyService`:** chạy `mongodb-memory-server` (đã có trong devDependencies).
  - Dữ liệu trộn: `teacherId`, `studentIds`, `childrenIds` có cả bản chuỗi lẫn ObjectId (chèn thẳng bằng `collection.insertOne` để giả dữ liệu cũ).
  - Bảng đúng/sai cho từng hàm × 4 vai trò.
  - Kiểm cache: spy `model.find`, mỗi Actor chỉ được truy vấn 1 lần.
  - Actor mới thì truy vấn lại.
- **E2E IDOR theo module:** đặt ở `test/authz/<module>.idor.e2e-spec.ts`, theo mẫu `test/payments-security.e2e-spec.ts`.
  - Fixture chung: 2 chi nhánh. Mỗi chi nhánh có GV-A1 (lớp A1: HS a1, a2), GV-A2 (lớp A2: HS a3), PH pa1 (con a1 qua `childEmail`), PH pa2 (con a3 qua `childrenIds` dạng chuỗi), cộng 1 lớp có id lưu dạng chuỗi.
  - Mỗi lỗi ở mục 3 thành một dòng `[route, actor, mục tiêu, mã mong đợi]`. Bắt buộc có cả **ca hợp lệ** (200), để không chặn nhầm người dùng thật.
  - Thêm `test/route-inventory.e2e-spec.ts` như mô tả ở (e).
- Chạy unit và e2e trong CI. Một module chỉ được đóng khi toàn bộ test IDOR của module đó xanh.

---

## 5. Thứ tự triển khai và phân công

Độ khó: S = dưới nửa ngày, M = 0,5 đến 1,5 ngày, L = 2 đến 3 ngày.

**Đợt 0: chặn nhanh, chưa cần phần lõi**

| Việc | Lỗi | Chủ | Độ khó |
|---|---|---|---|
| Tạm tắt đăng ký công khai, hoặc chuyển sang `pending` | G3-5, G3-V2, G3-9 | SEC | S |
| Ép `mustChangePassword`, đổi mật khẩu phải nhập mật khẩu cũ | G3-4 | SEC | S |
| Thêm `@Roles(Admin)` cấp class cho Finance | G4b-1 | BE | S |
| Projection cho `findByEmails`, `select:false` cho `passwordHash` | G5a-1 | BE | S |
| POST /notifications chỉ cho admin, lọc chủ sở hữu khi đọc/xoá | G5b-1, G5b-2 | BE | S |
| Xoá hoặc khoá route không client nào dùng: `/payment-requests/:id`, `/child/:studentId`, `/chat/test-message`; xoá module `orders` | G4a-1/2/3/4/5, G5a-4 (một phần) | BE | S |
| Trần `limit` cho leaderboard | G1-15 (một phần) | BE | S |

**Đợt 1: phần lõi (SEC, khoảng 2–3 ngày)**

`id.util`, `Actor`, `AccessPolicyService` kèm unit test, `AuthzModule`, sửa `BranchAccessGuard`, gộp RolesGuard (bước 1–2), fixture e2e, `@AnyRole`. Sau đó chuyển `payments` sang `policy.getChildIds` và xử lý G4b-V2.

**Đợt 2: tab BE theo module, xếp theo mức nghiêm trọng**

| Thứ tự | Module | Lỗi | Độ khó |
|---|---|---|---|
| 1 | attendance + sessions | G2-1/2/3/4/5/6/9/10/11/12/13, G2-V1 (bỏ ghi trong GET, auto-absent chỉ cho buổi APPROVED, cấm buổi quá khứ) | L |
| 2 | grades | G1-1/6/7/9/12/13/15/16/17 | L |
| 3 | assignments + submissions | G1-3/4/10/11/14/18/19/23, G1-V1 (unique index) | M |
| 4 | assessments | G1-2/5/8 | S |
| 5 | users + imports + invites | G3-1/2/3/6/7/8, G3-V1/V3. Thêm endpoint admin liên kết `childrenIds`. Job ép đổi mật khẩu cho tài khoản còn `123456789` | L |
| 6 | classes | G2-7/8/14/15, G2-V2 | M |
| 7 | notifications | G5b-3/5/11 (lưu trạng thái đọc theo từng người cần đổi schema) | M |
| 8 | documents (+ FE/mobile) | G5a-2/3/6/8/9/10 | M |
| 9 | chat | G5a-4/5/7, G5a-V1 | M |
| 10 | feedback | G5b-6/7/8, G5b-V1/V2, G5b-9 | M |
| 11 | payment-requests + tuition | G4a-V1 | S |
| 12 | finance + admin-stats + expenses | G4b-2/3/4, G4b-V1 | S |
| 13 | incidents, goals | G5b-4/10, G1-20/21/22 | S |

**Đợt 3 (SEC):** bật chặn mặc định cho RolesGuard (bước 3), kiểm Swagger trên Render, kiểm việc join phòng WS cho `paymentStatusUpdated`, rà lại các mục "chưa chắc".

---

## 6. Câu hỏi chính sách cần chủ dự án chốt

| # | Câu hỏi | Lựa chọn | Đề xuất và lý do |
|---|---|---|---|
| 1 | Có giữ tự đăng ký công khai không? | A. Bỏ hẳn: chỉ admin tạo, import hoặc gửi lời mời. B. Giữ form, nhưng tài khoản ở trạng thái `pending`, admin duyệt rồi mới cấp token. C. Giữ như hiện tại | **B.** Không bỏ trang đăng ký đang có, lại dùng lại được luồng duyệt sẵn có (`registerByInvite` → approvals). Đóng được G3-5, G3-V2. Nếu web không còn dùng trang đăng ký thì chọn A |
| 2 | Lấy liên kết phụ huynh–con từ đâu? | A. Chỉ `childrenIds` do admin đặt (cần thêm màn liên kết). B. `childrenIds` + `childEmail` do admin hoặc import đặt (lowercase, chỉ tài khoản học sinh). C. Giữ ghép theo tên, SĐT, mã | **B.** Import hiện dựa vào `childEmail`, còn `childrenIds` chưa có API nào ghi. Bỏ ghép theo tên, SĐT, mã sẽ đóng G3-1, G3-7, G3-V1 mà không làm đứt liên kết PH đang có |
| 3 | Giáo viên được xem thông tin người dùng đến đâu? | A. Chỉ HS lớp mình dạy và PH của các em. B. Danh sách tên và mã trong chi nhánh; hồ sơ chi tiết (SĐT, ngày sinh, thông tin PH, học bổng) chỉ của HS lớp mình. C. Toàn chi nhánh, đầy đủ (như hiện tại) | **B.** Giữ được các màn cần chọn học sinh trong chi nhánh mà vẫn khoá thông tin cá nhân của trẻ ngoài lớp mình. Đóng G3-2, G3-6 |
| 4 | Học sinh và phụ huynh được xem bảng xếp hạng ở mức nào? | A. Tắt, chỉ thấy hạng của mình. B. Thấy top tối đa 20 trong lớp hoặc chi nhánh của mình, chỉ tên và điểm TB, không có id và chuyên cần; xếp hạng đầy đủ chỉ GV và admin xem. C. Như hiện tại (toàn hệ thống, không giới hạn) | **B.** Giữ được tính năng thi đua, đồng thời chặn việc dò id và điểm của mọi học sinh, vốn là bước mở đầu cho G1-1, G1-3, G2-4. Đóng G1-15, G1-17 |
