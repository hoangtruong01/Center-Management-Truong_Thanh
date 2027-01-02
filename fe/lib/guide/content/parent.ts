import { Banknote, CalendarDays, ChartColumn, KeyRound, MessageCircle } from "lucide-react";
import type { GuideTopic } from "@/lib/guide/types";

const topics: GuideTopic[] = [
  {
    title: "Lịch học và xin nghỉ",
    icon: CalendarDays,
    guides: [
      {
        id: "xem-lich",
        title: "Xem lịch học của con",
        section: "schedule",
        when: "Khi muốn biết con học buổi nào, mấy giờ, phòng nào và có đi học không.",
        steps: [
          "Chọn con ở đầu màn, nếu anh/chị có nhiều con học ở trung tâm.",
          "Xem các buổi học trong tuần. Buổi đã học có ghi con có mặt hay vắng.",
        ],
        notes: ["Không thấy con ở đây thì liên hệ trung tâm để được liên kết tài khoản."],
        keywords: ["thời khóa biểu", "điểm danh", "giờ học"],
      },
      {
        id: "xin-nghi",
        title: "Xin nghỉ học cho con",
        section: "schedule",
        when: "Khi con ốm hoặc nhà có việc. Gửi càng sớm càng tốt.",
        steps: [
          "Bấm **Xin nghỉ**, rồi chọn con.",
          "Chọn buổi xin nghỉ. Nghỉ dài ngày thì bấm **Nhiều ngày**.",
          "Chọn lý do. Thêm ảnh giấy khám bệnh nếu có.",
          "Bấm **Gửi đơn**.",
        ],
        notes: [
          "Đơn được duyệt thì buổi đó mới tính là có phép.",
          "Chọn lý do **Khác** thì cần viết thêm ghi chú.",
          "Con học nhiều lớp thì mỗi lớp là một đơn riêng, giáo viên lớp nào duyệt đơn của lớp đó.",
        ],
        keywords: ["nghỉ ốm", "nghỉ phép", "báo nghỉ"],
      },
      {
        id: "xem-don-nghi",
        title: "Xem hoặc hủy đơn xin nghỉ",
        section: "schedule",
        when: "Khi muốn biết đơn đã được duyệt chưa, hoặc con đi học lại được.",
        steps: [
          "Bấm **Đơn xin nghỉ** ở đầu màn.",
          "Xem trạng thái của đơn. Đơn bị từ chối có ghi lý do.",
          "Muốn hủy thì bấm **Hủy đơn** ở đơn đang chờ duyệt.",
        ],
        notes: ["Đơn đã duyệt thì không hủy được nữa. Con đi học lại thì nhắn cho giáo viên."],
        keywords: ["rút đơn", "đã duyệt chưa"],
      },
    ],
  },
  {
    title: "Kết quả học tập",
    icon: ChartColumn,
    guides: [
      {
        id: "xem-tien-do",
        title: "Xem điểm và số buổi nghỉ của con",
        section: "progress",
        when: "Khi muốn theo dõi việc học của con.",
        steps: [
          "Chọn con ở đầu màn.",
          "Xem điểm từng môn và số buổi con có mặt, vắng hoặc đi muộn.",
        ],
        keywords: ["bảng điểm", "chuyên cần", "học lực"],
      },
      {
        id: "xem-lop-da-hoc",
        title: "Xem lại lớp con đã học",
        section: "progress",
        when: "Khi con đã chuyển lớp, đang bảo lưu hoặc đã nghỉ học.",
        steps: [
          "Chọn con ở đầu màn.",
          "Tìm phần **Lớp đã học**, rồi bấm vào lớp cần xem.",
          "Xem số buổi con có mặt, điểm trung bình và điểm từng bài.",
        ],
        notes: [
          "Chỉ xem được đến ngày con rời lớp.",
          "Muốn cho con học lại thì gọi trung tâm theo số hiện trên màn này.",
          "Học phí còn nợ của lớp cũ vẫn nằm ở mục Học phí.",
        ],
        keywords: ["lớp cũ", "học lại", "kết quả cũ"],
      },
    ],
  },
  {
    title: "Học phí",
    icon: Banknote,
    guides: [
      {
        id: "dong-hoc-phi",
        title: "Đóng học phí",
        section: "payments",
        when: "Khi có thông báo học phí mới. Xem hạn đóng ở từng khoản.",
        steps: [
          "Ở khoản cần đóng, bấm **Thanh toán**.",
          "Kiểm tra lại tên con và số tiền, rồi bấm **Tiếp tục thanh toán**.",
          "Chọn **PayOS** để chuyển khoản, hoặc **Tiền mặt** để nộp tại trung tâm.",
        ],
        notes: [
          "Chọn **Tiền mặt** thì vẫn cần nộp tiền tại trung tâm. Trung tâm nhận tiền xong mới tính là đã đóng.",
          "Chuyển khoản rồi thì đừng chuyển thêm lần nữa. Chờ ít phút mà chưa thấy cập nhật thì liên hệ trung tâm.",
        ],
        keywords: ["nộp tiền", "chuyển khoản", "quét mã", "trả tiền"],
      },
      {
        id: "xem-lich-su-dong",
        title: "Xem lại các lần đã đóng",
        section: "payments",
        when: "Khi muốn kiểm tra trung tâm đã nhận tiền chưa.",
        steps: [
          "Bấm **Trang thanh toán và lịch sử**, rồi bấm **Lịch sử giao dịch**.",
          "Tìm lần đóng cần xem. **Thành công** là trung tâm đã nhận tiền.",
        ],
        keywords: ["lịch sử", "đã đóng chưa"],
      },
      {
        id: "xem-bien-lai",
        title: "Xem và tải biên lai",
        section: "payments",
        when: "Khi cần giấy xác nhận đã đóng học phí.",
        steps: [
          "Kéo xuống phần **Đã thanh toán**, tìm lần đóng cần xem.",
          "Bấm **Biên lai**.",
          "Bấm **Tải PDF** để lưu về máy, hoặc bấm **In**.",
        ],
        notes: [
          "Đóng tiền mặt thì có biên lai sau khi trung tâm xác nhận đã nhận tiền.",
          "Lần đóng trước khi có tính năng này không có biên lai, nên không có nút **Biên lai**.",
          "Đây là biên lai của trung tâm, không thay hóa đơn thuế.",
        ],
        keywords: ["hóa đơn", "phiếu thu", "chứng từ", "in"],
      },
    ],
  },
  {
    title: "Trao đổi",
    icon: MessageCircle,
    guides: [
      {
        id: "nhan-tin",
        title: "Nhắn tin cho giáo viên",
        section: "contacts",
        when: "Khi cần hỏi việc học của con hoặc báo việc riêng.",
        steps: ["Tìm giáo viên của con, rồi bấm **Chat**.", "Gõ nội dung và bấm nút gửi."],
        notes: ["Xin nghỉ học thì gửi đơn, không chỉ nhắn tin. Có đơn được duyệt mới tính là có phép."],
        keywords: ["tin nhắn", "thầy cô", "liên lạc"],
      },
      {
        id: "bao-su-co",
        title: "Báo sự cố",
        section: "incidents",
        when: "Khi trang web hoặc ứng dụng bị lỗi.",
        steps: [
          "Bấm **Báo cáo mới**.",
          "Chọn loại sự cố và nơi bị lỗi, rồi mô tả anh/chị đang làm gì thì gặp lỗi.",
          "Bấm **Gửi báo cáo sự cố**.",
          "Bấm **Lịch sử** để xem trung tâm trả lời.",
        ],
        keywords: ["báo lỗi", "hỏng", "góp ý"],
      },
    ],
  },
  {
    title: "Tài khoản của bạn",
    icon: KeyRound,
    guides: [
      {
        id: "doi-mat-khau",
        title: "Đổi mật khẩu",
        section: "overview",
        when: "Sau lần đăng nhập đầu tiên, hoặc khi nghi có người khác biết mật khẩu.",
        steps: [
          "Bấm vào ảnh đại diện ở góc trên bên phải, rồi chọn **Hồ sơ**.",
          "Bấm **Đổi mật khẩu**, nhập mật khẩu hiện tại và mật khẩu mới hai lần.",
          "Bấm **Lưu mật khẩu**.",
        ],
        notes: [
          "Các máy khác đang đăng nhập tài khoản này sẽ bị đăng xuất.",
          "Quên mật khẩu hiện tại thì liên hệ trung tâm để được cấp lại.",
        ],
        keywords: ["bảo mật", "quên mật khẩu"],
      },
      {
        id: "xem-thong-bao",
        title: "Xem thông báo",
        section: "overview",
        when: "Khi biểu tượng chuông ở góc trên có số mới.",
        steps: [
          "Bấm vào biểu tượng chuông ở góc trên bên phải.",
          "Thông báo của trung tâm: bấm **Xem chi tiết** để đọc đủ nội dung.",
          "Thông báo đổi lịch, nghỉ học hoặc học bù: đọc giờ cũ và giờ mới, rồi bấm **Xem lịch** để mở mục Lịch học.",
          "Bấm **Đã đọc** ở từng dòng hoặc **Đọc hết** để đánh dấu tất cả.",
        ],
        notes: [
          "Thông báo đã xóa không xem lại được.",
          "Trung tâm có thể thu hồi thông báo gửi nhầm. Khi đó thông báo không còn trong danh sách.",
        ],
        keywords: ["tin mới", "chuông", "nhắc nhở", "đổi lịch", "dời buổi", "đổi giờ học", "trung tâm gửi", "nghỉ lễ"],
      },
    ],
  },
];

export default topics;
