import type { GuideTopic } from "../types";

const REQUESTS = { label: "Mở Yêu cầu", to: "/(tabs)/admin/requests" };
const PAYMENTS = { label: "Mở Thanh toán", to: "/(tabs)/admin/payments" };
const BRANCHES = { label: "Mở Cơ sở", to: "/(tabs)/admin/branches" };

/** Requests, money and the center itself: second half of the admin guides. */
export const officeTopics: GuideTopic[] = [
  {
    title: "Yêu cầu cần xử lý",
    icon: "file-tray-full",
    guides: [
      {
        id: "duyet-don-nghi",
        title: "Duyệt đơn xin nghỉ",
        where: "Quản lý › Yêu cầu",
        when: "Khi phụ huynh gửi đơn xin nghỉ cho con.",
        steps: [
          "Chọn **Đơn xin nghỉ**, bấm vào đơn cần xem.",
          "Xem buổi nghỉ, lý do và ảnh kèm.",
          "Bấm **Duyệt**, hoặc bấm **Từ chối** và ghi lý do.",
        ],
        notes: [
          "Đơn được duyệt thì buổi đó ghi là \"Có phép\".",
          "Phụ huynh đọc được lý do từ chối.",
          "Giáo viên của lớp cũng duyệt được đơn này.",
        ],
        keywords: "nghỉ phép, có phép",
        open: REQUESTS,
      },
      {
        id: "yeu-cau-mat-khau",
        title: "Xử lý yêu cầu quên mật khẩu",
        where: "Quản lý › Yêu cầu",
        when: "Khi có người bấm \"Quên mật khẩu\" ở màn đăng nhập.",
        steps: [
          "Chọn **Quên mật khẩu**, bấm vào yêu cầu cần xử lý.",
          "Gọi số điện thoại hiện trên màn để chắc là đúng người.",
          "Bấm **Cấp mật khẩu tạm** rồi xác nhận.",
          "Gửi mật khẩu tạm cho người đó, rồi bấm **Đã giao, đóng**.",
        ],
        notes: ["Cấp mật khẩu xong, yêu cầu tự chuyển sang **Đã đóng**."],
        keywords: "cấp lại mật khẩu, không đăng nhập được",
        open: REQUESTS,
      },
      {
        id: "yeu-cau-lien-he",
        title: "Trả lời yêu cầu liên hệ, đăng ký",
        where: "Quản lý › Yêu cầu",
        when: "Khi có người để lại thông tin hoặc đăng ký tài khoản.",
        steps: [
          "Chọn **Liên hệ** hoặc **Đăng ký**, bấm vào yêu cầu.",
          "Gọi cho người gửi theo số trên màn.",
          "Yêu cầu liên hệ: bấm **Đánh dấu đã xử lý**. Yêu cầu đăng ký: bấm **Duyệt** hoặc **Từ chối**.",
        ],
        notes: ["Xem lại các yêu cầu cũ ở **Đã đóng**."],
        keywords: "tư vấn, học sinh mới, gọi lại",
        open: REQUESTS,
      },
    ],
  },
  {
    title: "Học phí và thu chi",
    icon: "cash",
    guides: [
      {
        id: "tien-mat",
        title: "Xác nhận đã nhận tiền mặt",
        where: "Quản lý › Thanh toán",
        when: "Khi gia đình chọn trả tiền mặt và đã nộp tại trung tâm.",
        steps: [
          "Bấm **Chờ xác nhận TM** để chỉ xem các khoản tiền mặt đang chờ.",
          "Bấm vào khoản cần xác nhận, so tên học sinh và số tiền với tiền đã nhận.",
          "Bấm **Xác nhận thanh toán TM**.",
        ],
        notes: [
          "Bấm là ghi nhận ngay và không huỷ được. Chỉ bấm khi đã cầm tiền.",
          "Gia đình đổi ý, không nộp nữa thì huỷ trên web: mục Thu học phí, tab Chờ xác nhận.",
        ],
        keywords: "thu tiền, nộp tiền, đóng tiền",
        open: PAYMENTS,
      },
      {
        id: "bien-lai",
        title: "Xem và gửi biên lai",
        where: "Quản lý › Thanh toán",
        when: "Khi gia đình cần giấy xác nhận đã đóng tiền.",
        steps: [
          "Gõ tên học sinh hoặc số biên lai vào ô tìm, rồi bấm vào giao dịch cần xem.",
          "Bấm **Xem biên lai**.",
          "Bấm **Gửi** hoặc **Tải về**. Trên iPhone là một nút **Lưu hoặc gửi**.",
        ],
        notes: [
          "Số biên lai tự cấp khi nhận tiền, không sửa và không dùng lại.",
          "Đã hoàn tiền thì biên lai vẫn còn và ghi rõ số tiền đã hoàn.",
          "Giao dịch trước khi có tính năng này không có biên lai.",
          "Địa chỉ trên biên lai là địa chỉ của cơ sở. Cần đổi thì sửa ở mục Quản lý › Cơ sở.",
          "Đây là biên lai của trung tâm, không thay hoá đơn thuế.",
        ],
        keywords: "hoá đơn, giấy thu, pdf, chứng từ, hoàn tiền",
        open: PAYMENTS,
      },
      {
        id: "tao-khoan-thu",
        title: "Tạo khoản thu cho lớp",
        web: "Thu học phí",
        when: "Mỗi tháng hoặc mỗi kỳ, khi bắt đầu thu học phí.",
        steps: [
          "Bấm **Tạo yêu cầu mới**.",
          "Chọn cơ sở, khối, môn rồi chọn một hoặc nhiều lớp. Chưa chọn lớp nào thì tạo cho tất cả lớp đang hiện.",
          "Điền tiêu đề, số tiền và hạn thanh toán. Số tiền là bắt buộc.",
          "Xem lại số lớp ghi trên nút **Tạo yêu cầu cho** … lớp, rồi bấm nút đó.",
        ],
        notes: ["Học bổng được trừ tự động.", "Gia đình nhận thông báo và đóng được ngay trong ứng dụng."],
        keywords: "thu học phí, yêu cầu đóng tiền",
      },
      {
        id: "giam-mien-gia-han",
        title: "Giảm, miễn hoặc gia hạn cho một em",
        web: "Thu học phí",
        when: "Khi một em cần mức thu hoặc hạn đóng khác các bạn trong lớp.",
        steps: [
          "Ở khoản thu của lớp, bấm **Chi tiết**.",
          "Ở em cần sửa, bấm **Sửa khoản**, rồi chọn **Điều chỉnh số tiền**, **Miễn** hoặc **Gia hạn**.",
          "Ghi lý do rồi lưu.",
        ],
        notes: ["Gia đình chỉ thấy số tiền hoặc hạn mới, không thấy lý do."],
        keywords: "giảm học phí, lùi hạn, miễn phí",
      },
      {
        id: "hoc-bong",
        title: "Cấp học bổng",
        web: "Học bổng",
        when: "Khi giảm học phí cho một em trong nhiều kỳ.",
        steps: [
          "Bấm **Cấp học bổng**, chọn học sinh.",
          "Chọn loại, mức giảm và kỳ bắt đầu. Bỏ trống kỳ kết thúc nếu không thời hạn.",
          "Chọn giữ nguyên hay tính lại các khoản chưa đóng, ghi lý do rồi bấm **Cấp học bổng**.",
        ],
        notes: ["Chỉ giảm một lần thì dùng **Sửa khoản** ở mục Thu học phí."],
        keywords: "giảm học phí, ưu đãi",
      },
      {
        id: "cong-no",
        title: "Xuất danh sách còn nợ",
        web: "Thu học phí",
        when: "Khi cần gọi nhắc hoặc đối chiếu cuối tháng.",
        steps: ["Bấm **Xuất công nợ**.", "Chọn cơ sở và lớp.", "Tải file Excel về máy."],
        keywords: "nợ học phí, quá hạn, excel, báo cáo",
      },
      {
        id: "them-chi",
        title: "Ghi một khoản chi",
        where: "Quản lý › Tài chính",
        when: "Khi trung tâm chi tiền mặt bằng, điện nước, mua sắm.",
        steps: [
          "Chọn một cơ sở ở đầu màn. Đang để **Tất cả cơ sở** thì chưa ghi được khoản chi.",
          "Ở ô **Tổng Chi**, bấm **+ Thêm**.",
          "Điền số tiền, nội dung và **Ngày chi**, rồi bấm **Thêm chi phí**.",
        ],
        notes: [
          "Khoản chi được trừ vào lợi nhuận của tháng có ngày chi đó.",
          "Cơ sở đã vô hiệu hóa chỉ xem lại được, không ghi thêm khoản chi.",
        ],
        keywords: "chi phí, thu chi, lợi nhuận",
        open: { label: "Mở Tài chính", to: "/(tabs)/admin/finance" },
      },
    ],
  },
  {
    title: "Trung tâm",
    icon: "business",
    guides: [
      {
        id: "them-co-so",
        title: "Thêm hoặc sửa cơ sở",
        where: "Quản lý › Cơ sở",
        when: "Khi mở cơ sở mới, hoặc cơ sở đổi địa chỉ, số điện thoại.",
        steps: [
          "Thêm mới: bấm nút dấu + ở góc trên bên phải, điền tên và địa chỉ, rồi bấm **Thêm**.",
          "Sửa: bấm vào cơ sở, sửa thông tin rồi bấm **Lưu**.",
        ],
        notes: ["Cơ sở không dùng nữa thì mở ra và bấm **Vô hiệu hóa cơ sở**. Dữ liệu cũ vẫn còn."],
        keywords: "chi nhánh, địa chỉ",
        open: BRANCHES,
      },
      {
        id: "xu-ly-su-co",
        title: "Xử lý sự cố được báo",
        where: "Quản lý › Sự cố",
        when: "Khi giáo viên, học sinh hoặc phụ huynh gửi báo cáo sự cố.",
        steps: [
          "Bấm vào sự cố cần xem.",
          "Bấm **Bắt đầu xử lý** để người gửi biết đã có người nhận.",
          "Xong việc thì ghi cách giải quyết ở **Ghi chú xử lý**, rồi bấm **Đánh dấu đã xử lý**.",
        ],
        notes: ["Người gửi đọc được nội dung giải quyết."],
        keywords: "lỗi, báo cáo, phản hồi",
        open: { label: "Mở Sự cố", to: "/(tabs)/admin/incidents" },
      },
      {
        id: "ky-danh-gia",
        title: "Mở kỳ đánh giá giáo viên",
        where: "Quản lý › Đánh giá GV",
        when: "Khi muốn lấy ý kiến của học sinh về giáo viên.",
        steps: [
          "Bấm nút dấu + để tạo kỳ mới.",
          "Điền tên kỳ, chọn cơ sở, **Ngày bắt đầu** và **Ngày kết thúc**.",
          "Bấm **Tạo kỳ đánh giá**.",
          "Khi đã có đánh giá, bấm **Thống kê** ở kỳ đó để xem kết quả.",
        ],
        notes: ["Học sinh đánh giá ẩn danh. Xoá một kỳ là xoá cả các đánh giá trong kỳ đó."],
        keywords: "khảo sát, nhận xét giáo viên",
        open: { label: "Mở Đánh giá GV", to: "/(tabs)/admin/evaluations" },
      },
    ],
  },
];
