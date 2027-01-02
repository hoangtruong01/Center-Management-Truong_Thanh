# Chế độ bảo trì

Admin bật, tắt ở trang Bảo trì trên web (Quản trị → Trung tâm). Khi bật, giáo viên, học sinh và phụ huynh không dùng được web và app; admin vẫn đăng nhập và làm việc bình thường. Không ai bị đăng xuất: tắt bảo trì là dùng tiếp được ngay.

- Hệ thống **không tự tắt** theo giờ dự kiến. Xong việc phải bấm **Tắt bảo trì**.
- Khởi động lại hoặc deploy lại backend thì vẫn đang bảo trì.
- Tiền chuyển qua PayOS trong lúc bảo trì vẫn được ghi nhận, vẫn có biên lai.
- Nhắc học phí và quét điểm danh tạm nghỉ, hết bảo trì thì chạy tiếp. Lượt nhắc học phí trong ngày chỉ chạy bù tới 19 giờ.
- Bảo trì trùng giờ điểm danh thì giờ đó kéo dài thêm đúng thời gian bị mất, việc tự ghi vắng cũng lùi theo, nên không em nào bị ghi vắng oan.
- Trang theo dõi tác vụ có thể báo "Quét điểm danh" bị trễ nếu bảo trì quá 60 phút. Hết bảo trì khoảng 15 phút thì tự hết.

Không còn dùng biến môi trường `MAINTENANCE_MESSAGE`. Máy chủ nào đang đặt thì xoá đi, để lại cũng không có tác dụng.

Không có bước nào phải chạy trên database: trạng thái nằm ở bảng mới `maintenance`, backend tự tạo khi admin lưu lần đầu.

## Không vào được web để tắt

Gọi `POST <địa chỉ API>/admin/maintenance/stop` bằng access token của một admin. Gọi lại nhiều lần không sao.
