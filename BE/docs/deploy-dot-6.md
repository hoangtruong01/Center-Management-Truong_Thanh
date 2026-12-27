# Triển khai Đợt 6

> Trạng thái: **chưa deploy**. Chủ dự án cho phép riêng thì mới deploy.
>
> Task trong đợt (BE): PLT-07 (chỉ `GET /health`). Làm sau khi xong [Đợt 5](deploy-dot-5.md).

Không có biến môi trường mới. `RENDER_GIT_COMMIT` do Render tự đặt.

## 1. Sau khi deploy — kiểm tra nhanh

- [ ] Mở `<địa chỉ API>/health`: trả `{"status":"ok","commit":"<7 ký tự>"}`. `commit` phải trùng commit mới nhất trên `main`. Chỉ phát hành app sau khi đã trùng.

## Ghi chú nội bộ (cho dev)

- `GET /health` công khai. Database không trả lời trong 2 giây thì trả 503 `{"status":"unavailable","commit":...}`.
- Muốn đặt `/health` làm Health Check Path trên Render thì cân nhắc trước: khi database mất kết nối, Render sẽ coi backend là hỏng và khởi động lại liên tục, dù khởi động lại không sửa được database.
