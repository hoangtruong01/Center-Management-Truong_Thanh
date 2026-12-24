# Giáo dục Trường Thành: ứng dụng di động

Ứng dụng Expo (React Native) cho học sinh, phụ huynh, giáo viên và admin của trung tâm. Dùng chung backend NestJS với bản web.

- Expo SDK 54, Expo Router, Zustand, Axios
- Mã ứng dụng (bundle id / package): `com.truongthanh.giaoduc`
- Tên hiển thị: Giáo dục Trường Thành

## Chạy khi phát triển

```bash
cd mobile
npm install
npm start          # quét QR bằng Expo Go, hoặc bấm a (Android) / i (iOS)
npx tsc --noEmit   # kiểm tra kiểu
```

Địa chỉ API: để trống thì app tự dùng máy đang chạy Metro, cổng 3000 (điện thoại cùng Wi-Fi). Muốn chỉ định thì chép `.env.example` thành `.env` và điền `EXPO_PUBLIC_API_URL`. File `.env` không được commit.

## Build và phát hành

### Người dùng cần chuẩn bị

| Tài khoản | Dùng để | Ghi chú |
|---|---|---|
| Expo (expo.dev) | Build trên máy chủ EAS, quản lý biến môi trường | Miễn phí có giới hạn lượt build |
| Google Play Console | Đưa app lên CH Play | Phí đăng ký một lần |
| Apple Developer Program | Build iOS, TestFlight, App Store | Phí hằng năm, cần máy hoặc tài khoản Apple |

Khoá ký app, mật khẩu, file `.jks`, `.p8`, `.p12` và khoá tài khoản dịch vụ Google **không** đưa vào repo. Để EAS tự tạo và giữ khoá ký (mặc định khi build lần đầu).

### Bước 1: cài EAS CLI và liên kết dự án (làm một lần)

```bash
npm install -g eas-cli
eas login
cd mobile
eas init          # tạo dự án trên Expo, ghi projectId vào app.json
```

### Bước 2: đặt địa chỉ API theo từng loại build

Bản `preview` và `production` bắt buộc dùng địa chỉ `https://` công khai. Nếu để trống, hoặc dùng localhost, IP nội bộ hay `http://`, build sẽ dừng ngay ([app.config.js](app.config.js)).

```bash
eas env:create --environment preview    --name EXPO_PUBLIC_API_URL --value https://<api-staging>
eas env:create --environment production --name EXPO_PUBLIC_API_URL --value https://<api-chinh-thuc>
```

Các loại build trong [eas.json](eas.json):

| Profile | Dùng cho | Kết quả |
|---|---|---|
| `development` | Thử nội bộ khi phát triển | APK |
| `preview` | Bản thử cho người dùng, trỏ API staging | APK cài trực tiếp |
| `production` | Đưa lên cửa hàng, trỏ API chính thức | AAB (Android), IPA (iOS); số build tự tăng |

### Bước 3: build APK thử (Android)

```bash
eas build --platform android --profile preview
```

Build xong, EAS trả về đường link và mã QR. Mở link trên điện thoại Android để tải APK, cho phép "cài ứng dụng không rõ nguồn" nếu máy hỏi.

### Bước 4: đưa lên CH Play

```bash
eas build  --platform android --profile production
eas submit --platform android --profile production
```

- Lần đầu: tạo ứng dụng trên Google Play Console với package `com.truongthanh.giaoduc`. Google yêu cầu tải bản AAB đầu tiên lên bằng tay trong Console. Từ lần sau mới dùng được `eas submit`.
- `eas submit` cần khoá tài khoản dịch vụ Google (file JSON). Tải lên EAS khi được hỏi, không để trong repo.
- Bản gửi lên nằm ở kênh **Thử nghiệm nội bộ**, trạng thái bản nháp. Kiểm tra xong mới đẩy lên kênh chính thức trong Console.
- Cần điền trong Console: chính sách quyền riêng tư (đường link), mục an toàn dữ liệu, phân loại nội dung, ảnh chụp màn hình.

### Bước 5: đưa lên App Store (iOS)

```bash
eas build  --platform ios --profile production
eas submit --platform ios --profile production
```

- EAS hỏi đăng nhập Apple ID và tự tạo chứng chỉ, hồ sơ cấp phép.
- Bản gửi lên xuất hiện trong TestFlight trên App Store Connect. Thử xong thì tạo phiên bản, điền mô tả, ảnh chụp màn hình, chính sách quyền riêng tư, rồi gửi Apple duyệt.
- Apple yêu cầu có tài khoản demo để duyệt. Tạo một tài khoản riêng cho việc này, không dùng tài khoản thật.

### Trước mỗi lần phát hành

1. Tăng `version` trong [app.json](app.json) khi có thay đổi người dùng thấy được (ví dụ 1.0.0 → 1.1.0). Số build do EAS tự quản lý.
2. `npx tsc --noEmit` và `npx expo-doctor` đều phải đạt.
3. Thử bản `preview` trên máy thật: đăng nhập từng vai trò, thanh toán PayOS trên staging, điểm danh khi mất mạng.

## Biểu tượng và màn khởi động

- `assets/images/icon.png` (1024×1024, nền trắng), `adaptive-icon.png` (Android), `splash-icon.png` và `favicon.png` được tạo từ logo `fe/public/logo.png` (500×500).
- Khi có file logo gốc dạng vector hoặc PNG từ 1024px trở lên, nên tạo lại các ảnh này cho sắc nét hơn.

## Cấu trúc thư mục

```
mobile/
├── app/            # Màn hình (Expo Router, theo tên file)
│   ├── (auth)/     # Đăng nhập
│   ├── (tabs)/     # Các tab chính và khu admin
│   └── ...         # Màn riêng: đổi mật khẩu, kết quả thanh toán, điểm, ...
├── components/     # Thành phần dùng lại
├── lib/            # API, store Zustand, xử lý ngoại tuyến, thanh toán
├── assets/images/  # Biểu tượng, màn khởi động
├── app.json        # Cấu hình Expo
├── app.config.js   # Chặn build cửa hàng trỏ tới API không an toàn
└── eas.json        # Các loại build EAS
```
