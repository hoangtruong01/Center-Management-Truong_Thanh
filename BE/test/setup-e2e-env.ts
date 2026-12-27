/**
 * Chạy trước mọi bộ test e2e (setupFiles trong jest-e2e.json).
 *
 * Chặn test chạm vào database thật: đặt MONGODB_URI trỏ tới một cổng không dùng TRƯỚC khi
 * ConfigModule đọc file .env (biến đã có trong process.env được ưu tiên, .env không ghi đè).
 * Mỗi bộ test phải tự đặt lại MONGODB_URI bằng mongodb-memory-server; bộ nào quên
 * sẽ lỗi kết nối ngay thay vì âm thầm dùng database trong .env.
 */
process.env.MONGODB_URI =
  'mongodb://127.0.0.1:9/e2e-phai-dung-mongodb-memory-server';

// Cron quét điểm danh chạy mỗi 15 phút theo đồng hồ thật, chen vào giữa test thì kết quả sai.
// Test cần cron thì tự bỏ biến này.
process.env.DISABLE_CRON = 'true';
