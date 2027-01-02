import type { GuideTopic } from "../types";
import { accountTopic, reportIncident } from "./account";

const MANY = "Có nhiều con thì chọn tên con ở đầu màn.";

export const parentTopics: GuideTopic[] = [
  {
    title: "Theo dõi con học",
    icon: "trending-up",
    guides: [
      {
        id: "xem-lich-con",
        title: "Xem lịch học của con",
        where: "Lịch học",
        when: "Khi muốn biết con học buổi nào, giờ nào, và con đã đến lớp chưa.",
        steps: [
          "Mở tab **Lịch học**.",
          MANY,
          "Bấm vào ngày cần xem. Buổi đã điểm danh ghi **Có mặt**, **Đi trễ**, **Vắng** hoặc **Có phép**.",
        ],
        notes: [
          "Buổi ghi **Nghỉ** là lớp nghỉ buổi đó.",
          "Lớp đổi ngày hoặc giờ học thì bạn nhận thông báo, và lịch ở đây đổi theo.",
          "Không thấy con? Gọi trung tâm để nối tài khoản của bạn với con.",
        ],
        keywords: "thời khoá biểu, điểm danh, không thấy con",
        open: { label: "Mở Lịch học", to: "/(tabs)/schedule" },
      },
      {
        id: "xem-diem-con",
        title: "Xem điểm của con",
        where: "Trang chủ › Tiến độ",
        when: "Khi giáo viên đã chấm bài của con.",
        steps: [
          "Ở **Trang chủ**, bấm **Tiến độ**.",
          MANY,
          "Bấm vào môn học để xem từng bài và nhận xét của giáo viên.",
        ],
        keywords: "kết quả học tập, điểm trung bình",
        open: { label: "Mở Tiến độ", to: "/grades" },
      },
      {
        id: "chuyen-can-con",
        title: "Xem con nghỉ bao nhiêu buổi",
        where: "Trang chủ › Chuyên cần",
        when: "Khi muốn xem lại cả tháng con đi học thế nào.",
        steps: [
          "Ở **Trang chủ**, kéo xuống phần **Mục khác**, bấm **Chuyên cần**.",
          MANY,
          "Xem tỉ lệ có mặt. Bấm mũi tên để xem tháng khác.",
        ],
        keywords: "vắng, đi muộn, điểm danh",
        open: { label: "Mở Chuyên cần", to: "/attendance" },
      },
      {
        id: "bai-tap-con",
        title: "Xem bài tập của con",
        where: "Trang chủ › Bài tập của con",
        when: "Khi muốn biết con còn bài nào chưa nộp.",
        steps: [
          "Ở **Trang chủ**, kéo xuống phần **Mục khác**, bấm **Bài tập của con**.",
          "Xem số bài **Chưa nộp**, **Quá hạn** ở đầu màn, rồi xem từng bài bên dưới.",
          "Bấm vào một bài để xem yêu cầu, bài con nộp và điểm.",
        ],
        notes: ["Phụ huynh chỉ xem, không nộp thay con."],
        keywords: "bài về nhà, hạn nộp",
        open: { label: "Mở Bài tập của con", to: "/assignments" },
      },
      {
        id: "lop-da-hoc",
        title: "Xem lại lớp con đã học",
        where: "Trang chủ › Lớp học",
        when: "Khi con đã rời lớp, đang bảo lưu hoặc đã nghỉ, và bạn muốn xem lại điểm, chuyên cần.",
        steps: [
          "Ở **Trang chủ**, kéo xuống phần **Mục khác**, bấm **Lớp học**.",
          MANY,
          "Kéo xuống phần **Lớp đã học**, bấm vào lớp cần xem.",
        ],
        notes: [
          "Lớp đã học chỉ xem lại được đến ngày rời lớp.",
          "Con đang **Bảo lưu** hoặc **Đã nghỉ** muốn học lại thì gọi trung tâm để được xếp lớp.",
          "Khoản học phí còn nợ vẫn đóng được ở tab **Học phí**.",
        ],
        keywords: "bảo lưu, nghỉ học, rời lớp, học lại, lớp cũ",
        open: { label: "Mở Lớp học", to: "/(tabs)/classes" },
      },
    ],
  },
  {
    title: "Xin nghỉ",
    icon: "document-text",
    guides: [
      {
        id: "xin-nghi-cho-con",
        title: "Xin nghỉ cho con",
        where: "Lịch học",
        when: "Khi con ốm hoặc gia đình có việc. Gửi trước giờ học.",
        steps: [
          "Mở tab **Lịch học**, chọn ngày, rồi bấm **Xin nghỉ** ở buổi con cần nghỉ.",
          "Muốn nghỉ nhiều buổi thì chọn thêm buổi, hoặc bấm **Nhiều ngày**.",
          "Chọn lý do. Gửi kèm ảnh giấy khám nếu có.",
          "Bấm **Gửi đơn** và chờ giáo viên hoặc trung tâm duyệt.",
        ],
        notes: [
          "Có kết quả, bạn nhận thông báo trong tab **Thông báo**.",
          "Đơn được duyệt thì buổi đó ghi là **Có phép**.",
        ],
        keywords: "nghỉ ốm, nghỉ phép, vắng",
        open: { label: "Mở Lịch học", to: "/(tabs)/schedule" },
      },
      {
        id: "huy-don",
        title: "Xem lại hoặc huỷ đơn xin nghỉ",
        where: "Trang chủ › Xin nghỉ",
        when: "Khi muốn biết đơn đã duyệt chưa, hoặc con đi học lại được.",
        steps: [
          "Ở **Trang chủ**, kéo xuống phần **Mục khác**, bấm **Xin nghỉ**.",
          "Xem trạng thái của từng đơn.",
          "Con vẫn đi học thì bấm **Huỷ đơn** rồi xác nhận.",
        ],
        keywords: "rút đơn, trạng thái đơn",
        open: { label: "Mở Xin nghỉ", to: "/leave" },
      },
    ],
  },
  {
    title: "Học phí",
    icon: "wallet",
    guides: [
      {
        id: "dong-hoc-phi",
        title: "Đóng học phí cho con",
        where: "Học phí",
        when: "Khi nhận thông báo có khoản thu mới hoặc sắp đến hạn.",
        steps: [
          "Mở tab **Học phí**. " + MANY,
          "Ở khoản cần đóng, bấm **Thanh toán ngay**.",
          "Chọn **PayOS** để chuyển khoản, quét mã, hoặc **Tiền mặt**, rồi bấm **Thanh toán**.",
          "Trả tiền mặt thì nộp tại trung tâm và chờ xác nhận.",
        ],
        notes: [
          "Chuyển khoản xong, quay lại ứng dụng và bấm **Đã thanh toán - Kiểm tra ngay**.",
          "Trung tâm vừa đổi số tiền thì ứng dụng báo số mới trước khi bạn trả.",
        ],
        keywords: "nộp tiền, chuyển khoản, qr, tiền mặt",
        open: { label: "Mở Học phí", to: "/(tabs)/payments" },
      },
      {
        id: "bien-lai",
        title: "Xem và gửi biên lai học phí",
        where: "Học phí",
        when: "Khi cần giữ lại hoặc gửi giấy xác nhận đã đóng tiền.",
        steps: [
          "Mở tab **Học phí**, kéo xuống phần **Đã thanh toán**.",
          "Ở lần thanh toán cần xem, bấm **Biên lai**.",
          "Bấm **Gửi** để gửi qua Zalo hoặc thư, bấm **Tải về** để lưu vào máy. Trên iPhone là một nút **Lưu hoặc gửi**.",
        ],
        notes: [
          "Chuyển khoản thì có biên lai ngay. Tiền mặt thì có sau khi trung tâm xác nhận.",
          "Lần đóng tiền trước khi có tính năng này không có biên lai trong ứng dụng. Cần giấy xác nhận thì liên hệ trung tâm.",
          "Đây là biên lai của trung tâm, không thay hoá đơn thuế.",
        ],
        keywords: "hoá đơn, giấy thu, pdf, chứng từ",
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
        title: "Nhắn tin cho giáo viên của con",
        where: "Chat",
        when: "Khi cần hỏi về việc học của con.",
        steps: [
          "Mở tab **Chat**.",
          "Bấm nút bút viết ở góc trên bên phải, tìm tên giáo viên.",
          "Bấm vào tên, viết tin rồi gửi.",
        ],
        keywords: "chat, liên hệ, tin nhắn",
        open: { label: "Mở Chat", to: "/(tabs)/incidents" },
      },
      reportIncident,
    ],
  },
  accountTopic,
];
