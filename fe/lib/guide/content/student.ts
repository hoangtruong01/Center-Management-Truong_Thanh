import {
  BookOpen,
  CalendarDays,
  ChartColumn,
  KeyRound,
  MessageCircle,
} from "lucide-react";
import type { GuideTopic } from "@/lib/guide/types";

const topics: GuideTopic[] = [
  {
    title: "Lịch học và bài tập",
    icon: CalendarDays,
    guides: [
      {
        id: "xem-lich",
        title: "Xem lịch học",
        section: "schedule",
        when: "Khi muốn biết hôm nay học gì, mấy giờ, phòng nào.",
        steps: [
          "Xem các buổi học trong tuần này.",
          "Muốn xem tuần khác thì chọn tuần ở đầu màn. Bấm **Tuần hiện tại** để quay lại tuần này.",
        ],
        notes: [
          "Xin nghỉ học thì nhờ bố mẹ gửi đơn từ tài khoản phụ huynh.",
          "Buổi có đơn xin nghỉ thì bấm **Xem đơn** để biết đơn đã được duyệt chưa.",
        ],
        keywords: ["thời khóa biểu", "giờ học", "phòng học", "xin nghỉ"],
      },
      {
        id: "nop-bai",
        title: "Nộp bài tập",
        section: "assignments",
        when: "Khi thầy cô giao bài. Xem hạn nộp ở từng bài.",
        steps: [
          "Ở **Cần làm**, mở bài cần nộp.",
          "Chọn file bài làm, hoặc gõ câu trả lời.",
          "Xem lại đã đủ bài chưa, rồi bấm **Nộp bài**.",
        ],
        notes: [
          "Mỗi bài chỉ nộp được một lần.",
          "Nộp sau hạn vẫn được, nhưng bài ghi là nộp muộn.",
          "Nộp tối đa 5 file, mỗi file không quá 10 MB.",
        ],
        keywords: ["bài về nhà", "btvn", "gửi bài"],
      },
      {
        id: "xem-bai-cham",
        title: "Xem bài đã được chấm",
        section: "assignments",
        when: "Khi thầy cô đã chấm bài em nộp.",
        steps: ["Bấm **Đã chấm**.", "Mở bài để xem điểm và lời nhận xét."],
        notes: ["Bài nộp rồi mà chưa chấm thì nằm ở **Đã nộp**."],
        keywords: ["điểm bài tập", "nhận xét"],
      },
    ],
  },
  {
    title: "Điểm và kết quả học",
    icon: ChartColumn,
    guides: [
      {
        id: "xem-diem",
        title: "Xem điểm",
        section: "grades",
        when: "Khi muốn xem điểm từng môn, từng bài.",
        steps: ["Xem điểm trung bình của từng lớp.", "Bấm **Chi tiết** để xem điểm từng bài."],
        keywords: ["bảng điểm", "điểm kiểm tra"],
      },
      {
        id: "xem-tien-do",
        title: "Xem tiến độ học tập",
        section: "progress",
        when: "Khi muốn biết mình đi học đều không và điểm đang lên hay xuống.",
        steps: ["Mở mục Tiến độ học tập.", "Xem số buổi có mặt và điểm của em theo thời gian."],
        keywords: ["chuyên cần", "số buổi nghỉ"],
      },
      {
        id: "xem-lop-da-hoc",
        title: "Xem lại lớp đã học",
        section: "progress",
        when: "Khi em đã chuyển lớp, đang bảo lưu hoặc đã nghỉ học.",
        steps: [
          "Tìm phần **Lớp đã học**, rồi bấm vào lớp cần xem.",
          "Xem số buổi có mặt, điểm trung bình và điểm từng bài.",
        ],
        notes: [
          "Chỉ xem được đến ngày em rời lớp.",
          "Muốn học lại thì gọi trung tâm theo số hiện trên màn này.",
        ],
        keywords: ["lớp cũ", "học lại", "kết quả cũ"],
      },
      {
        id: "xem-xep-hang",
        title: "Xem bảng xếp hạng",
        section: "leaderboard",
        when: "Khi muốn biết mình đang đứng thứ mấy.",
        steps: [
          "Bấm **Top điểm** để xem theo điểm, hoặc **Chuyên cần** để xem theo số buổi có mặt.",
          "Xem dòng Vị trí hiện tại của bạn để biết em đang đứng thứ mấy.",
        ],
        notes: ["Em chưa có điểm hoặc chưa được điểm danh thì chưa có tên trong bảng."],
        keywords: ["thứ hạng", "top"],
      },
    ],
  },
  {
    title: "Tài liệu và học phí",
    icon: BookOpen,
    guides: [
      {
        id: "tai-tai-lieu",
        title: "Tải tài liệu",
        section: "documents",
        when: "Khi thầy cô gửi bài giảng hoặc đề ôn tập.",
        steps: ["Tìm tài liệu cần lấy.", "Bấm **Tải xuống**."],
        keywords: ["bài giảng", "đề cương", "download"],
      },
      {
        id: "xem-hoc-phi",
        title: "Xem và đóng học phí",
        section: "payments",
        when: "Khi có thông báo học phí mới. Học phí thường do bố mẹ đóng.",
        steps: [
          "Xem số tiền và hạn đóng, rồi bấm **Thanh toán** ở khoản cần đóng.",
          "Kiểm tra lại số tiền, rồi bấm **Tiếp tục thanh toán**.",
          "Chọn **PayOS** để chuyển khoản, hoặc **Tiền mặt** để nộp tại trung tâm.",
        ],
        notes: [
          "Chọn **Tiền mặt** thì vẫn phải nộp tiền tại trung tâm. Trung tâm nhận tiền xong mới tính là đã đóng.",
        ],
        keywords: ["đóng tiền", "chuyển khoản", "nợ"],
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
        ],
        keywords: ["hóa đơn", "phiếu thu", "in"],
      },
    ],
  },
  {
    title: "Trao đổi",
    icon: MessageCircle,
    guides: [
      {
        id: "nhan-tin",
        title: "Nhắn tin cho thầy cô",
        section: "contacts",
        when: "Khi cần hỏi bài hoặc báo việc riêng.",
        steps: ["Tìm thầy cô cần nhắn, rồi bấm **Chat**.", "Gõ nội dung và bấm nút gửi."],
        keywords: ["tin nhắn", "hỏi bài"],
      },
      {
        id: "danh-gia-giao-vien",
        title: "Đánh giá giáo viên",
        section: "evaluations",
        when: "Khi trung tâm mở đợt đánh giá.",
        steps: [
          "Bấm **Đánh giá** ở thầy cô cần nhận xét.",
          "Chọn số sao cho từng câu. Viết thêm nhận xét nếu muốn.",
          "Bấm **Gửi đánh giá**.",
        ],
        notes: ["Thầy cô không thấy tên em."],
        keywords: ["nhận xét thầy cô", "khảo sát"],
      },
      {
        id: "bao-su-co",
        title: "Báo sự cố",
        section: "incidents",
        when: "Khi trang web hoặc ứng dụng bị lỗi.",
        steps: [
          "Bấm **Báo cáo mới**.",
          "Chọn loại sự cố và nơi bị lỗi, rồi mô tả em đang làm gì thì gặp lỗi.",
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
        when: "Khi nghi có người khác biết mật khẩu, hoặc đã dùng chung máy.",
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
