# Triển khai Đợt 7

> Mọi bước trên database, đúng thứ tự và cách khôi phục: xem [Các bước trên database](cac-buoc-database.md).

> Trạng thái: **đã deploy** (`661beed`).
>
> Task trong đợt (BE): DAT-08 (xoay vòng refresh token, đăng xuất máy này). Làm sau khi xong [Đợt 6](deploy-dot-6.md).

Không có biến môi trường mới. Không có script dữ liệu.

## 1. Trước khi deploy

**Bản web có phần đồng bộ hai tab phải lên trước.** Bản web cũ để mỗi tab giữ refresh token riêng: mở hai tab với backend mới thì sau vài lần làm mới token (khoảng một, hai giờ) cả hai tab có thể bị đăng xuất.

```bash
npm run build
npm run db:indexes -- --check
npm run db:indexes
```

Index mới: TTL trên `refresh_tokens.expiresAt`, để bản ghi phiên tự xoá khi token cuối cùng hết hạn. Thiếu index này thì đăng nhập và làm mới token vẫn đúng, chỉ là bản ghi cũ không tự xoá.

## 2. Deploy

Web trước, backend sau. Người đang đăng nhập không bị văng: refresh token cấp trước lần deploy này vẫn dùng được tới khi hết hạn, lần làm mới đầu tiên thì đổi sang kiểu mới. App đang cài dùng được với backend mới.

## 3. Sau khi deploy — kiểm tra nhanh

- [ ] Mở `<địa chỉ API>/health`: `commit` trùng commit mới nhất trên `main`.
- [ ] Web và app đang đăng nhập từ trước: tải lại, vẫn vào được, không phải đăng nhập lại.
- [ ] Đăng nhập một tài khoản trên hai trình duyệt, đăng xuất ở một bên: bên kia vẫn dùng bình thường.
- [ ] Mở hai tab cùng một trình duyệt, dùng cả hai trong hơn hai giờ: không tab nào bị đăng xuất.
- [ ] Đổi mật khẩu, hoặc admin khoá tài khoản: các máy khác bị đăng xuất ngay như trước.

## Ghi chú nội bộ (cho dev)

- Mỗi lần đăng nhập là một bản ghi trong `refresh_tokens`. Chỉ lưu mã của token, không lưu token.
- Mỗi phiên chỉ có một refresh token còn hiệu lực. Gửi lại token liền trước trong 30 giây thì nhận đúng token đã cấp. Quá 30 giây mà token kế tiếp chưa dùng thì được cấp token mới, token kế tiếp cũ bị bỏ. Các trường hợp dùng lại khác: thu hồi cả phiên, trả 401 `AUTH_SESSION_REVOKED`.
- `POST /auth/logout` `{ refreshToken, pushToken? }`: không cần access token, gọi lại nhiều lần vẫn thành công. Access token đang có còn dùng được tới khi hết hạn (mặc định 1 giờ).
- `POST /auth/refresh` gặp lỗi database thì trả 500, trước đây trả 401. Client không nên đăng xuất người dùng khi gặp 5xx hoặc mất mạng.
- Xoá collection `refresh_tokens` thì mọi người phải đăng nhập lại.
- Quay về bản backend cũ: không cần dọn gì, token đã cấp vẫn dùng được.
