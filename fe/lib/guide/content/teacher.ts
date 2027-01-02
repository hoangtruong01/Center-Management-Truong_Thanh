import {
  BookOpen,
  CalendarDays,
  ClipboardCheck,
  KeyRound,
  MessageCircle,
} from "lucide-react";
import type { GuideTopic } from "@/lib/guide/types";

const topics: GuideTopic[] = [
  {
    title: "Lịch dạy và điểm danh",
    icon: CalendarDays,
    guides: [
      {
        id: "diem-danh",
        title: "Điểm danh buổi học",
        section: "schedule",
        when: "Trong giờ đầu của buổi dạy. Ví dụ ca 18:00 đến 20:00 thì điểm danh từ 18:00 đến 19:00.",
        steps: [
          "Trên lịch tuần, bấm vào buổi học cần điểm danh.",
          "Chọn **Có mặt**, **Vắng** hoặc **Đi muộn** cho từng em.",
          "Ghi chú buổi học nếu cần.",
          "Bấm **Lưu điểm danh**.",
        ],
        notes: [
          "Quên điểm danh đầu giờ thì làm ở lượt cuối buổi, từ 15 phút trước khi tan học đến 30 phút sau khi tan học.",
          "Hết lượt cuối buổi mà em nào chưa được điểm danh thì em đó bị tính là vắng.",
          "Em có đơn nghỉ đã duyệt thì tự ghi là Có phép.",
        ],
        keywords: ["chấm vắng", "sĩ số", "quên điểm danh", "chưa mở", "mấy giờ"],
      },
      {
        id: "sua-diem-danh",
        title: "Sửa lại điểm danh",
        section: "schedule",
        when: "Khi chọn nhầm, hoặc em đến sau khi bạn đã lưu.",
        steps: [
          "Trên lịch tuần, bấm vào buổi học cần sửa.",
          "Chọn lại trạng thái đúng cho em đó.",
          "Bấm **Lưu điểm danh**.",
        ],
        notes: [
          "Mỗi buổi có hai lượt sửa. Lượt đầu kéo dài 60 phút từ giờ vào học. Lượt cuối từ 15 phút trước khi tan học đến 30 phút sau khi tan học.",
          "Ví dụ ca 18:00 đến 20:00: sửa được từ 18:00 đến 19:00 và từ 19:45 đến 20:30. Giữa hai lượt chỉ xem được.",
          "Hết lượt cuối thì điểm danh bị khóa. Cần sửa thì nhờ trung tâm.",
        ],
        keywords: ["điểm danh nhầm", "đi muộn", "quá hạn", "đã khóa", "mở lại"],
      },
      {
        id: "duyet-don-nghi",
        title: "Trả lời đơn xin nghỉ",
        section: "schedule",
        when: "Khi phụ huynh gửi đơn xin nghỉ cho em trong lớp của bạn.",
        steps: [
          "Bấm **Đơn xin nghỉ** ở đầu màn.",
          "Xem buổi xin nghỉ, lý do và ảnh đính kèm nếu có.",
          "Đồng ý thì bấm **Duyệt**. Không đồng ý thì bấm **Từ chối** và ghi lý do.",
        ],
        notes: [
          "Đơn được duyệt thì buổi đó tự ghi là Có phép.",
          "Phụ huynh đọc được lý do từ chối.",
        ],
        keywords: ["nghỉ phép", "có phép"],
      },
    ],
  },
  {
    title: "Lớp học và tài liệu",
    icon: BookOpen,
    guides: [
      {
        id: "xem-lop",
        title: "Xem học sinh trong lớp",
        section: "classes",
        when: "Khi cần xem danh sách lớp, số buổi đi học và điểm của từng em.",
        steps: ["Chọn lớp cần xem.", "Bấm **Chi tiết** ở em cần xem kỹ."],
        keywords: ["danh sách lớp", "sĩ số", "học lực"],
      },
      {
        id: "xuat-diem-danh",
        title: "Tải điểm danh của lớp về Excel",
        section: "classes",
        when: "Cuối tháng, hoặc khi cần gửi báo cáo.",
        steps: [
          "Chọn lớp, rồi bấm **Xuất điểm danh**.",
          "Chọn tháng.",
          "Bấm **Tải file Excel**.",
        ],
        keywords: ["báo cáo chuyên cần", "in điểm danh"],
      },
      {
        id: "gui-tai-lieu",
        title: "Gửi tài liệu cho lớp",
        section: "documents",
        when: "Khi muốn học sinh có bài giảng hoặc đề ôn tập.",
        steps: [
          "Bấm **Tải lên tài liệu mới** và chọn file trong máy.",
          "Điền tiêu đề, rồi chọn lớp được xem.",
          "Chọn **Chỉ lớp học** hoặc **Cộng đồng** ở phần phạm vi.",
          "Bấm **Tải lên**.",
        ],
        notes: [
          "Chưa chọn lớp thì học sinh ở mọi lớp của bạn đều xem được.",
          "Chọn **Cộng đồng** thì người ngoài lớp của bạn cũng xem được.",
          "Mỗi file không quá 50 MB.",
        ],
        keywords: ["bài giảng", "đề cương", "upload"],
      },
      {
        id: "xem-xep-hang",
        title: "Xem bảng xếp hạng lớp",
        section: "leaderboard",
        when: "Khi muốn khen em học tốt hoặc đi học đều.",
        steps: ["Bấm **Top điểm** để xem theo điểm.", "Bấm **Chuyên cần** để xem theo số buổi có mặt."],
        keywords: ["khen thưởng", "thứ hạng"],
      },
    ],
  },
  {
    title: "Bài tập và điểm",
    icon: ClipboardCheck,
    guides: [
      {
        id: "giao-bai",
        title: "Giao bài tập",
        section: "grading",
        when: "Khi muốn học sinh làm bài và nộp trên trang web.",
        steps: [
          "Ở phần Quản lý Bài Tập, bấm **+ Tạo Bài Mới**.",
          "Điền tên bài, chọn lớp, loại bài, hạn nộp và điểm tối đa.",
          "Bấm **Tạo Bài**.",
        ],
        notes: ["Em nộp sau hạn vẫn nộp được, nhưng bài ghi là nộp muộn."],
        keywords: ["bài về nhà", "giao bài", "btvn"],
      },
      {
        id: "cham-bai-nop",
        title: "Chấm bài học sinh đã nộp",
        section: "grading",
        when: "Khi có em đã nộp bài tập bạn giao.",
        steps: [
          "Ở phần Quản lý Bài Tập, bấm **Xem Bài Nộp** ở bài cần chấm.",
          "Mở bài của từng em, rồi bấm **Chấm Điểm**.",
          "Nhập điểm và nhận xét.",
          "Bấm **✓ Xác Nhận**.",
        ],
        notes: ["Chấm nhầm thì bấm **Chấm lại**. Điểm mới thay cho điểm cũ."],
        keywords: ["cho điểm", "nhận xét", "sửa điểm"],
      },
      {
        id: "nhap-diem-kiem-tra",
        title: "Nhập điểm bài làm trên giấy",
        section: "grading",
        when: "Khi lớp kiểm tra tại chỗ và bạn chỉ cần ghi điểm.",
        steps: [
          "Ở phần Quản lý Chấm Bài, bấm **+ Tạo Chấm Bài**.",
          "Điền tên bài, chọn lớp và điểm tối đa, rồi bấm **Tạo Bài**.",
          "Bấm **Chấm Điểm** ở bài vừa tạo.",
          "Nhập điểm từng em, rồi bấm **Cập Nhật Điểm**.",
        ],
        notes: ["Điểm lẻ nhập dấu phẩy được, ví dụ 7,5."],
        keywords: ["kiểm tra", "thi", "vào điểm"],
      },
      {
        id: "xuat-bang-diem",
        title: "Tải bảng điểm của lớp về Excel",
        section: "grading",
        when: "Cuối kỳ, hoặc khi họp phụ huynh.",
        steps: [
          "Bấm **Xuất bảng điểm** và chọn lớp.",
          "Chọn ngày bắt đầu, ngày kết thúc, hoặc để trống để lấy toàn bộ.",
          "Bấm **Tải file Excel**.",
        ],
        keywords: ["in bảng điểm", "họp phụ huynh"],
      },
    ],
  },
  {
    title: "Trao đổi",
    icon: MessageCircle,
    guides: [
      {
        id: "nhan-tin",
        title: "Nhắn tin cho học sinh, phụ huynh",
        section: "contacts",
        when: "Khi cần hỏi thăm hoặc dặn dò riêng.",
        steps: [
          "Tìm người cần nhắn, rồi bấm **Chat**.",
          "Gõ nội dung và bấm nút gửi.",
        ],
        keywords: ["tin nhắn", "liên lạc"],
      },
      {
        id: "xem-danh-gia",
        title: "Xem đánh giá của học sinh",
        section: "ratings",
        when: "Sau khi trung tâm mở đợt đánh giá.",
        steps: ["Mở mục Đánh giá nhận được.", "Xem điểm trung bình và các nhận xét."],
        notes: [
          "Cần ít nhất 3 đánh giá thì mới hiện chi tiết.",
          "Bạn không thấy tên người đánh giá.",
        ],
        keywords: ["nhận xét", "sao"],
      },
      {
        id: "bao-su-co",
        title: "Báo sự cố",
        section: "incidents",
        when: "Khi trang web hoặc ứng dụng bị lỗi.",
        steps: [
          "Bấm **Báo cáo mới**.",
          "Chọn loại sự cố và nơi bị lỗi, rồi mô tả bạn đang làm gì thì gặp lỗi.",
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
          "Thông báo đổi lịch, nghỉ học hoặc học bù: đọc giờ cũ và giờ mới, rồi bấm **Xem lịch** để mở mục Lịch dạy.",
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
