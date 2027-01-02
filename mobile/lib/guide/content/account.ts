import type { GuideTopic } from "../types";

const PROFILE = { label: "Mở Tài khoản", to: "/(tabs)/profile" };

/** The same for every role: last topic of the list. */
export const accountTopic: GuideTopic = {
  title: "Tài khoản của bạn",
  icon: "person-circle",
  guides: [
    {
      id: "doi-mat-khau",
      title: "Đổi mật khẩu",
      where: "Tài khoản",
      when: "Khi bạn muốn đặt mật khẩu mới, hoặc nghi có người khác biết mật khẩu.",
      steps: [
        "Mở tab **Tài khoản**, bấm **Đổi mật khẩu**.",
        "Nhập **Mật khẩu hiện tại**.",
        "Nhập mật khẩu mới hai lần rồi bấm **Đổi mật khẩu**.",
      ],
      notes: [
        "Mật khẩu mới có ít nhất 8 ký tự.",
        "Không nhớ mật khẩu hiện tại: đăng xuất, rồi bấm **Quên mật khẩu** ở màn đăng nhập.",
      ],
      keywords: "quên mật khẩu, password, bảo mật",
      open: PROFILE,
    },
    {
      id: "sua-thong-tin",
      title: "Sửa họ tên, số điện thoại",
      where: "Tài khoản",
      when: "Khi bạn đổi số điện thoại hoặc tên đang hiện sai.",
      steps: [
        "Mở tab **Tài khoản**, bấm **Thông tin cá nhân**.",
        "Sửa họ tên hoặc số điện thoại.",
        "Bấm **Lưu thay đổi**.",
      ],
      notes: ["Email dùng để đăng nhập nên không tự sửa được. Cần đổi email thì liên hệ trung tâm."],
      keywords: "cập nhật, hồ sơ, sđt",
      open: PROFILE,
    },
    {
      id: "bat-thong-bao",
      title: "Bật hoặc tắt thông báo trên điện thoại",
      where: "Tài khoản",
      when: "Khi bạn không nhận được thông báo, hoặc muốn tắt trên máy này.",
      steps: [
        "Mở tab **Tài khoản**, tìm phần Thông báo.",
        "Gạt nút ở dòng **Thông báo trên điện thoại**.",
        "Nếu dòng này ghi **Đang tắt trong Cài đặt của điện thoại**, bấm **Mở Cài đặt để bật lại** và cho phép thông báo.",
      ],
      notes: ["Tắt ở đây thì thông báo vẫn có trong tab **Thông báo** của ứng dụng."],
      keywords: "chuông, push, không báo",
      open: PROFILE,
    },
    {
      id: "xem-thong-bao",
      title: "Xem thông báo của trung tâm",
      where: "Thông báo",
      when: "Khi trung tâm báo lịch nghỉ, họp, hoặc lớp đổi lịch học.",
      steps: [
        "Mở tab **Thông báo**. Thông báo chưa đọc có chấm tròn bên cạnh.",
        "Bấm vào một thông báo để xem đủ nội dung.",
      ],
      notes: [
        "Lớp đổi lịch thì thông báo ghi cả giờ cũ và giờ mới. Bấm vào để mở lịch.",
        "Trung tâm thu hồi thông báo nào thì thông báo đó không còn trong danh sách.",
        "Khi hệ thống bảo trì, ứng dụng hiện màn báo kèm số hotline và tự mở lại khi xong. Bạn không phải đăng nhập lại.",
      ],
      keywords: "nghỉ lễ, họp phụ huynh, đổi lịch, dời buổi, bảo trì, không vào được",
      open: { label: "Mở Thông báo", to: "/(tabs)/notifications" },
    },
    {
      id: "dang-xuat-het",
      title: "Đăng xuất khỏi mọi thiết bị",
      where: "Tài khoản",
      when: "Khi bạn mất điện thoại hoặc đã đăng nhập trên máy của người khác.",
      steps: [
        "Mở tab **Tài khoản**, bấm **Đăng xuất khỏi mọi thiết bị**.",
        "Bấm **Đăng xuất hết** để xác nhận.",
        "Đăng nhập lại trên máy của bạn.",
      ],
      notes: ["Sau đó nên đổi mật khẩu để người khác không đăng nhập lại được."],
      keywords: "mất máy, thoát",
      open: PROFILE,
    },
  ],
};

/** Teacher, student and parent report a problem the same way. */
export const reportIncident = {
  id: "bao-su-co",
  title: "Báo sự cố cho trung tâm",
  where: "Trang chủ › Sự cố",
  when: "Khi ứng dụng báo lỗi, dữ liệu sai hoặc bạn cần trung tâm xử lý một việc.",
  steps: [
    "Ở **Trang chủ**, kéo xuống phần **Mục khác**, bấm **Sự cố**.",
    "Bấm nút dấu + để tạo báo cáo mới.",
    "Chọn loại sự cố, bấm **Tiếp tục**.",
    "Mô tả điều đang xảy ra, ít nhất 10 ký tự, rồi bấm **Gửi báo cáo**.",
  ],
  notes: ["Phản hồi của trung tâm hiện ngay trong báo cáo bạn đã gửi."],
  keywords: "lỗi, hỏng, góp ý",
  open: { label: "Mở Sự cố", to: "/incidents-report" },
};
