import type { GuideTopic } from "../types";
import { accountTopic, reportIncident } from "./account";

const SCHEDULE = { label: "Mở Lịch dạy", to: "/(tabs)/schedule" };
const ASSIGNMENTS = { label: "Mở Chấm bài", to: "/assignments" };

export const teacherTopics: GuideTopic[] = [
  {
    title: "Lên lớp",
    icon: "calendar",
    guides: [
      {
        id: "diem-danh",
        title: "Điểm danh một buổi",
        where: "Lịch dạy",
        when: "Trong 60 phút đầu buổi học. Mở lại từ 15 phút trước giờ tan đến 30 phút sau giờ tan.",
        steps: [
          "Mở tab **Lịch dạy**, chọn ngày, rồi bấm **Điểm danh** ở buổi học.",
          "Bấm **Tất cả có mặt**. Em nào vắng thì bấm dấu X, em nào đi muộn thì bấm hình đồng hồ.",
          "Ghi thêm **Ghi chú buổi học** nếu cần.",
          "Bấm **Lưu điểm danh**.",
        ],
        notes: [
          "Mất mạng vẫn lưu được. Điểm danh nằm trên máy và tự gửi khi có mạng lại.",
          "Ví dụ buổi 18:00 đến 20:00: điểm danh từ 18:00 đến 19:00, mở lại để sửa từ 19:45 đến 20:30. Ở giữa chỉ xem được.",
          "Hết giờ mở lại thì buổi bị khoá, em chưa điểm danh bị ghi vắng. Cần sửa thì báo admin.",
          "Mất mạng đến lúc buổi đã tạm đóng: app giữ điểm danh trên máy và tự gửi khi mở lại. Bạn nhớ mở app lúc đó.",
          "Em có đơn đã duyệt hiện **Có phép**.",
        ],
        keywords: "vắng, có mặt, sửa điểm danh, mất mạng, giờ điểm danh, khoá, mở lại",
        open: SCHEDULE,
      },
      {
        id: "duyet-don-nghi",
        title: "Duyệt đơn xin nghỉ",
        where: "Trang chủ › Đơn xin nghỉ",
        when: "Khi phụ huynh gửi đơn xin nghỉ cho con trước buổi học.",
        steps: [
          "Ở **Trang chủ**, kéo xuống phần **Mục khác**, bấm **Đơn xin nghỉ**.",
          "Xem buổi nghỉ và lý do. Bấm vào đơn để xem ảnh kèm.",
          "Bấm **Duyệt**, hoặc bấm **Từ chối**, ghi lý do rồi bấm **Từ chối đơn**.",
        ],
        notes: [
          "Phụ huynh đọc được lý do từ chối.",
          "Trong lúc điểm danh, em có đơn hiện nút **Xem đơn** để duyệt ngay.",
        ],
        keywords: "nghỉ phép, có phép",
        open: { label: "Mở Đơn xin nghỉ", to: "/leave" },
      },
      {
        id: "xin-day-bu",
        title: "Xin dạy bù một buổi",
        where: "Trang chủ › Buổi bù",
        when: "Khi lớp đã nghỉ một buổi và cần học bù.",
        steps: [
          "Ở **Trang chủ**, kéo xuống phần **Mục khác**, bấm **Buổi bù**.",
          "Bấm **Mới**.",
          "Chọn lớp, buổi cần bù, ngày, giờ và phòng, rồi ghi lý do.",
          "Bấm **Gửi yêu cầu**.",
        ],
        notes: [
          "Học sinh chỉ thấy buổi bù sau khi trung tâm duyệt.",
          "Đang chờ duyệt thì mở yêu cầu để **Đổi giờ** hoặc **Rút yêu cầu**.",
        ],
        keywords: "học bù, đổi buổi, dời lịch",
        open: { label: "Mở Buổi bù", to: "/makeup" },
      },
    ],
  },
  {
    title: "Bài tập và tài liệu",
    icon: "document-text",
    guides: [
      {
        id: "giao-bai",
        title: "Giao bài cho lớp",
        where: "Trang chủ › Chấm bài",
        when: "Khi giao bài về nhà hoặc bài kiểm tra.",
        steps: [
          "Ở **Trang chủ**, bấm **Chấm bài**, rồi bấm **Giao bài**.",
          "Chọn **Bài tập** hoặc **Bài kiểm tra**, rồi chọn lớp.",
          "Điền tiêu đề, yêu cầu, **Hạn nộp** và **Điểm tối đa**.",
          "Bấm **Giao bài**.",
        ],
        notes: [
          "Học sinh và phụ huynh của lớp nhận thông báo ngay.",
          "Giao rồi vẫn sửa được nội dung và hạn, nhưng không đổi được lớp.",
        ],
        keywords: "bài tập về nhà, kiểm tra, hạn nộp",
        open: ASSIGNMENTS,
      },
      {
        id: "cham-bai",
        title: "Chấm điểm bài đã nộp",
        where: "Trang chủ › Chấm bài",
        when: "Khi học sinh đã nộp bài.",
        steps: [
          "Ở **Trang chủ**, bấm **Chấm bài**, rồi bấm vào bài cần chấm.",
          "Bấm vào tên em để xem bài làm.",
          "Nhập điểm và nhận xét.",
          "Bấm **Lưu điểm**. Còn bài khác thì bấm **Lưu và chấm bài tiếp**.",
        ],
        notes: [
          "Học sinh và phụ huynh thấy điểm ngay khi lưu.",
          "Chấm nhầm thì mở lại bài và bấm **Sửa điểm**.",
        ],
        keywords: "nhập điểm, sửa điểm, nhận xét",
        open: ASSIGNMENTS,
      },
      {
        id: "gui-tai-lieu",
        title: "Gửi tài liệu cho lớp",
        where: "Trang chủ › Tài liệu",
        when: "Khi chia sẻ đề cương, bài giảng.",
        steps: [
          "Ở **Trang chủ**, bấm **Tài liệu**, rồi bấm nút dấu + ở góc dưới bên phải.",
          "Chọn file và đặt tiêu đề.",
          "Ở **Phạm vi chia sẻ**, chọn **Lớp học** rồi chọn lớp nhận.",
          "Bấm **Tải lên**.",
        ],
        notes: ["Chọn **Cộng đồng** thì học sinh của mọi lớp đều xem được."],
        keywords: "file, đề cương, slide",
        open: { label: "Mở Tài liệu", to: "/(tabs)/materials" },
      },
      {
        id: "xuat-bang-diem",
        title: "Xuất bảng điểm của lớp",
        web: "Chấm bài",
        when: "Khi cần file điểm để in hoặc gửi cho trung tâm.",
        steps: ["Chọn lớp cần xuất.", "Bấm **Xuất bảng điểm**.", "Mở file Excel vừa tải về."],
        keywords: "excel, tổng kết, sổ điểm",
      },
    ],
  },
  {
    title: "Trao đổi",
    icon: "chatbubbles",
    guides: [
      {
        id: "nhan-tin",
        title: "Nhắn tin cho phụ huynh, học sinh",
        where: "Chat",
        when: "Khi cần trao đổi riêng về việc học.",
        steps: [
          "Mở tab **Chat**.",
          "Bấm nút bút viết ở góc trên bên phải, tìm tên người cần nhắn.",
          "Bấm vào tên, viết tin rồi gửi.",
        ],
        keywords: "chat, liên hệ, tin nhắn",
        open: { label: "Mở Chat", to: "/(tabs)/incidents" },
      },
      {
        id: "xem-danh-gia",
        title: "Xem đánh giá của học sinh",
        where: "Trang chủ › Đánh giá của tôi",
        when: "Sau mỗi kỳ đánh giá của trung tâm.",
        steps: [
          "Ở **Trang chủ**, kéo xuống phần **Mục khác**, bấm **Đánh giá của tôi**.",
          "Xem điểm trung bình và điểm theo từng lớp.",
          "Kéo xuống để đọc nhận xét.",
        ],
        notes: ["Cần ít nhất 3 đánh giá thì điểm và nhận xét mới hiện.", "Đánh giá là ẩn danh nên không hiện tên học sinh."],
        keywords: "nhận xét, điểm đánh giá",
        open: { label: "Mở Đánh giá của tôi", to: "/(tabs)/evaluations" },
      },
      reportIncident,
    ],
  },
  accountTopic,
];
