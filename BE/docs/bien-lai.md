# Biên lai học phí

Giao dịch PayOS hoặc tiền mặt thành công thì tự có số biên lai `BL-<năm>-<6 số>`, mỗi năm đếm lại từ 1 theo giờ Việt Nam. Số không đổi kể cả khi hoàn tiền. Giao dịch có trước tính năng này không có biên lai. Đây là biên lai nội bộ, không thay hoá đơn thuế.

## Tên, địa chỉ, hotline trên biên lai

Địa chỉ là địa chỉ của cơ sở, admin nhập ở mục **Cơ sở** trên web hoặc app. Cơ sở chưa có địa chỉ thì biên lai bỏ dòng này. Sửa địa chỉ cơ sở thì mọi biên lai của cơ sở đó hiện địa chỉ mới khi mở lại.

Tên trung tâm và hotline: đặt hai biến môi trường trên máy chủ backend (Render → service → **Environment**), rồi deploy lại. Không bắt buộc biến nào.

| Biến | Hiện ở đâu | Chưa đặt thì |
| --- | --- | --- |
| `CENTER_NAME` | Dòng đầu biên lai | Dùng "Giáo dục Trường Thành" |
| `CENTER_HOTLINE` | Dưới địa chỉ | Dùng "0943 459 221 – 0982 938 316" |

Tên cơ sở lấy theo cơ sở của học sinh lúc tạo giao dịch. Đổi biến môi trường thì mọi biên lai, kể cả biên lai cũ, hiện theo nội dung mới khi mở lại.

## Trước khi deploy

Tạo index theo [Các bước trên database](cac-buoc-database.md), bước 11.

## Kiểm tra sau khi deploy

- [ ] Admin xác nhận một khoản tiền mặt: giao dịch có số biên lai, tải PDF mở được, đủ dấu tiếng Việt.
- [ ] Mở một giao dịch cũ: không có nút biên lai.
- [ ] Sau ít nhất 15 phút, gọi `GET /admin/job-runs` bằng tài khoản admin: dòng `receipt-numbers` có `status` là `success`.

## Khi giao dịch thành công mà chưa có số

Tiền vẫn được ghi nhận bình thường. Cứ 15 phút backend tự cấp nốt số còn thiếu. Log có dòng `Chưa cấp được số biên lai` lặp lại thì gửi cho dev.

Số có thể cách quãng (ví dụ từ 17 sang 19) khi hai yêu cầu cùng tới một lúc. Số không bao giờ trùng hay dùng lại.
