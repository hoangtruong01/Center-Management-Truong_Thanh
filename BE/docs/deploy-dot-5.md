# Triển khai Đợt 5 (Sprint 2, phần làm sau Đợt 4)

> Mọi bước trên database, đúng thứ tự và cách khôi phục: xem [Các bước trên database](cac-buoc-database.md).

> Trạng thái: **đã deploy 27/12/2026** (`219ddfa`). Riêng `studentId` của `PATCH /notifications/read-all` và `DELETE /notifications` (`e5ef416`) lên ở lượt sau cùng ngày (`7cd748c`).
>
> **Bắt buộc làm đủ các bước trên database ở mục 1 trước khi nhập dữ liệu thật.**
>
> Thứ tự cho cả Đợt 3, 4, 5: sao lưu, gán kỳ thu cho khoản cũ ([Đợt 3](deploy-dot-3.md), mục 1.2), gộp điểm và bài nộp trùng ([Đợt 4](deploy-dot-4.md), mục 1.1), rồi chạy `db:indexes` một lần. Lệnh này tạo index của cả ba đợt.
>
> Task trong đợt (BE): ATT-05, CLS-10, NTF-02, lỗi còn lại của Đợt 4. Làm sau khi xong [Đợt 4](deploy-dot-4.md). Có thể deploy cùng lúc với Đợt 4, khi đó làm các bước của Đợt 4 trước.

Không có biến môi trường mới. Không có script dữ liệu.

## 1. Trước khi deploy

```bash
npm run build
npm run db:indexes -- --check
npm run db:indexes
```

Index mới: `notifications.user_newest` (`userId`, `createdAt`, `_id`), cho danh sách thông báo tải theo trang. Thiếu index này thì backend vẫn chạy đúng, chỉ chậm với người có nhiều thông báo.

## 2. Deploy

Backend trước, web và mobile sau. Bản web và mobile đang chạy vẫn dùng được với backend mới.

**Không phát hành bản app mới khi backend còn cũ.** Nút xoá tất cả thông báo của một con gửi kèm `studentId`. Backend cũ không hiểu tham số này nên sẽ xoá thông báo của mọi con, không lấy lại được.

## 3. Sau khi deploy — kiểm tra nhanh

- [ ] Giáo viên xin dời một buổi thử chưa tới giờ. Admin mở "Buổi chờ duyệt", từ chối kèm lý do: buổi về giờ cũ, giáo viên nhận thông báo có lý do, học sinh không nhận gì.
- [ ] Giáo viên xin dời một buổi rồi rút yêu cầu: buổi về giờ cũ.
- [ ] Dời một buổi thuộc lịch cố định sang ngày khác, cho nghỉ buổi đã dời, khôi phục ô cũ, rồi mở lại buổi đã dời: bị chặn, câu báo có giờ của ô cũ.
- [ ] Gán giáo viên dạy thay cho một buổi thử: giáo viên đó mở được danh sách học sinh và điểm danh, không thấy số điện thoại phụ huynh.
- [ ] Admin A cấp lại mật khẩu cho một tài khoản thử, admin B cấp tiếp ngay: B thấy câu báo có tên A và giờ cấp.
- [ ] Mở danh sách thông báo và một cuộc trò chuyện dài trên web, mobile: tin mới nhất hiện trước, không lỗi.
- [ ] Phụ huynh thử có 2 con, đánh dấu đã đọc tất cả ở con thứ nhất: thông báo của con thứ hai vẫn chưa đọc.

## 4. Thay đổi hành vi cần báo người dùng

- Không duyệt yêu cầu dời giờ thì buổi học trở lại giờ cũ, không còn bị huỷ. Giờ cũ đã qua mà chưa điểm danh, hoặc giáo viên đã có lịch khác vào giờ đó, thì buổi chuyển thành nghỉ và admin nhận thông báo "Cần xếp buổi bù".
- Giáo viên rút yêu cầu dời giờ: buổi trở lại giờ cũ.
- Giáo viên nhận thông báo khi yêu cầu dời giờ được duyệt hoặc không được duyệt.
- Không gán được giáo viên đã lưu trữ cho buổi học.
- Admin lọc lịch theo giáo viên thì thấy cả buổi dạy thay của giáo viên đó.
- Từ chối một yêu cầu chuyển lớp mà lần duyệt trước bị lỗi giữa chừng: học sinh được gỡ khỏi lớp mới.
- Cấp lại mật khẩu trong vòng 10 phút sau khi admin khác vừa cấp: phải xác nhận thêm.
- Bản web và mobile cũ chỉ hiện 100 thông báo và 100 tin nhắn mới nhất. Bản mới tải thêm khi cuộn.

## Ghi chú nội bộ (cho dev)

- Mã lỗi mới: `SESSION_OLD_SLOT_RESTORED`, `PASSWORD_JUST_RESET`, `TRANSFER_ALREADY_DONE` (409), `CHAT_WITH_REQUIRED` (400).
- Buổi học thêm trường ẩn `moveRequest` (giờ đã duyệt và người xin dời) và `restoredSlotOf`. Tài khoản thêm trường ẩn `passwordResetAt`, `passwordResetBy`. Dữ liệu cũ không có các trường này vẫn chạy như trước.
- Yêu cầu dời giờ tạo trước khi deploy không nhớ giờ cũ: từ chối thì buổi nghỉ ở giờ xin dời như trước. Nên xử lý hết "Buổi chờ duyệt" trước khi deploy.
- Nếu phải quay về bản backend cũ: từ chối yêu cầu dời lại thành huỷ buổi; các trường mới bị bỏ qua, không cần dọn. App đã gửi `studentId` khi xoá tất cả thông báo thì sẽ xoá của mọi con (xem mục 2).
