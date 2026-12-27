# Tạm gỡ (DAT-02)

Module này không còn được import trong `src/app.module.ts` vì lộ dữ liệu và không client nào gọi.
Xem `docs/backlog/tasks-be.md` mục DAT-02. Dữ liệu trong collection (`invoices`) giữ nguyên, không xoá.
Muốn bật lại phải sửa phân quyền trước (whitelist khi PATCH, GV không đọc được dữ liệu toàn hệ thống).
