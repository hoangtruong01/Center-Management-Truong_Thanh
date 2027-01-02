import type { GuideTopic } from "../types";
import { accountTopic, reportIncident } from "./account";

export const studentTopics: GuideTopic[] = [
  {
    title: "Học tập",
    icon: "book",
    guides: [
      {
        id: "nop-bai",
        title: "Nộp bài tập",
        where: "Trang chủ › Bài tập",
        when: "Khi giáo viên giao bài.",
        steps: [
          "Ở **Trang chủ**, bấm **Bài tập**, rồi bấm vào bài cần nộp.",
          "Xem yêu cầu và hạn nộp.",
          "Viết bài làm, hoặc bấm **Chụp ảnh**, **Chọn ảnh**, **Chọn file** để gửi kèm.",
          "Bấm **Nộp bài**, rồi xác nhận.",
        ],
        notes: [
          "Nộp rồi thì không sửa được, nên xem kỹ trước khi bấm.",
          "Quá hạn vẫn nộp được, bài sẽ ghi là nộp muộn.",
          "Bài đang làm được lưu nháp trên máy.",
        ],
        keywords: "bài về nhà, nộp muộn, gửi ảnh",
        open: { label: "Mở Bài tập", to: "/assignments" },
      },
      {
        id: "xem-lich",
        title: "Xem lịch học",
        where: "Lịch học",
        when: "Khi muốn biết hôm nay học gì, ở phòng nào.",
        steps: [
          "Mở tab **Lịch học**.",
          "Bấm vào ngày cần xem. Bấm mũi tên hai bên để sang tuần khác.",
          "Xem giờ, phòng và trạng thái điểm danh của từng buổi.",
        ],
        notes: [
          "Buổi ghi **Nghỉ** là lớp nghỉ buổi đó, em không cần đến.",
          "Lớp đổi ngày hoặc giờ học thì em nhận thông báo, và lịch ở đây đổi theo.",
        ],
        keywords: "thời khoá biểu, phòng học, giờ học",
        open: { label: "Mở Lịch học", to: "/(tabs)/schedule" },
      },
      {
        id: "xem-diem",
        title: "Xem điểm và nhận xét",
        where: "Trang chủ › Điểm số",
        when: "Khi giáo viên đã chấm bài.",
        steps: [
          "Ở **Trang chủ**, bấm **Điểm số**.",
          "Bấm vào môn học để xem từng bài và nhận xét của giáo viên.",
        ],
        keywords: "kết quả, điểm trung bình",
        open: { label: "Mở Điểm số", to: "/grades" },
      },
      {
        id: "tai-lieu",
        title: "Tải tài liệu của lớp",
        where: "Trang chủ › Tài liệu",
        when: "Khi cần đề cương hoặc bài giảng giáo viên đã gửi.",
        steps: ["Ở **Trang chủ**, bấm **Tài liệu**.", "Tìm tài liệu cần xem, rồi bấm **Tải xuống**."],
        keywords: "file, đề cương, download",
        open: { label: "Mở Tài liệu", to: "/(tabs)/materials" },
      },
      {
        id: "lop-da-hoc",
        title: "Xem lại lớp đã học",
        where: "Trang chủ › Lớp học",
        when: "Khi em đã rời lớp và muốn xem lại điểm, chuyên cần.",
        steps: [
          "Ở **Trang chủ**, kéo xuống phần **Mục khác**, bấm **Lớp học**.",
          "Kéo xuống phần **Lớp đã học**, bấm vào lớp cần xem.",
        ],
        notes: [
          "Lớp đã học chỉ xem lại được đến ngày rời lớp.",
          "Đang **Bảo lưu** hoặc **Đã nghỉ** mà muốn học lại thì gọi trung tâm để được xếp lớp.",
          "Khoản học phí còn nợ vẫn đóng được ở mục **Thanh toán**.",
        ],
        keywords: "bảo lưu, nghỉ học, rời lớp, học lại, lớp cũ",
        open: { label: "Mở Lớp học", to: "/(tabs)/classes" },
      },
      {
        id: "xin-nghi",
        title: "Xin nghỉ một buổi",
        where: "Ứng dụng của phụ huynh",
        when: "Khi em biết trước mình không đi học được.",
        steps: [
          "Nhờ bố mẹ mở ứng dụng bằng tài khoản phụ huynh.",
          "Bố mẹ mở tab **Lịch học**, bấm **Xin nghỉ** ở buổi em cần nghỉ rồi gửi đơn.",
          "Đơn được duyệt thì buổi đó của em ghi là **Có phép**.",
        ],
        notes: ["Tài khoản học sinh không tự gửi đơn được. Bố mẹ chưa có tài khoản thì gọi trung tâm."],
        keywords: "nghỉ học, ốm, nghỉ phép",
      },
    ],
  },
  {
    title: "Học phí",
    icon: "wallet",
    guides: [
      {
        id: "dong-hoc-phi",
        title: "Đóng học phí",
        where: "Trang chủ › Thanh toán",
        when: "Khi có khoản phải đóng.",
        steps: [
          "Ở **Trang chủ**, kéo xuống phần **Mục khác**, bấm **Thanh toán**.",
          "Ở khoản cần đóng, bấm **Thanh toán**.",
          "Chọn **PayOS** để chuyển khoản, quét mã, hoặc **Tiền mặt**, rồi bấm **Thanh toán**.",
          "Trả tiền mặt thì nộp tại trung tâm và chờ xác nhận.",
        ],
        notes: [
          "Chuyển khoản xong, quay lại ứng dụng và bấm **Đã thanh toán - Kiểm tra ngay**.",
          "Bấm **Tất cả** để xem cả các khoản đã đóng. Ở phần **Đã thanh toán**, bấm **Biên lai** để xem, lưu hoặc gửi.",
        ],
        keywords: "nộp tiền, chuyển khoản, qr, tiền mặt, biên lai, hoá đơn",
        open: { label: "Mở Học phí", to: "/(tabs)/payments" },
      },
    ],
  },
  {
    title: "Trao đổi",
    icon: "chatbubbles",
    guides: [
      {
        id: "nhan-tin",
        title: "Nhắn tin cho giáo viên",
        where: "Chat",
        when: "Khi cần hỏi bài hoặc báo giáo viên một việc.",
        steps: [
          "Mở tab **Chat**.",
          "Bấm nút bút viết ở góc trên bên phải, tìm tên giáo viên.",
          "Bấm vào tên, viết tin rồi gửi.",
        ],
        keywords: "chat, hỏi bài, tin nhắn",
        open: { label: "Mở Chat", to: "/(tabs)/incidents" },
      },
      {
        id: "danh-gia-gv",
        title: "Đánh giá giáo viên",
        where: "Trang chủ › Đánh giá GV",
        when: "Khi trung tâm mở kỳ đánh giá.",
        steps: [
          "Ở **Trang chủ**, kéo xuống phần **Mục khác**, bấm **Đánh giá GV**.",
          "Bấm vào giáo viên cần đánh giá.",
          "Chấm sao cho từng tiêu chí, viết nhận xét nếu muốn.",
          "Bấm **Gửi đánh giá**.",
        ],
        notes: ["Đánh giá hoàn toàn ẩn danh."],
        keywords: "nhận xét, khảo sát",
        open: { label: "Mở Đánh giá GV", to: "/(tabs)/evaluations" },
      },
      reportIncident,
    ],
  },
  accountTopic,
];
