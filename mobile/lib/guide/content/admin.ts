import type { GuideTopic } from "../types";
import { accountTopic } from "./account";
import { officeTopics } from "./admin-office";

const ACCOUNTS = { label: "Mở Tài khoản", to: "/(tabs)/admin/accounts" };
const CLASSES = { label: "Mở Khóa học", to: "/(tabs)/classes" };
const SCHEDULE = { label: "Mở Lịch dạy học", to: "/(tabs)/schedule" };
const ATTENDANCE = { label: "Mở Điểm danh", to: "/(tabs)/admin/attendance" };

export const adminTopics: GuideTopic[] = [
  {
    title: "Tài khoản người dùng",
    icon: "people",
    guides: [
      {
        id: "tao-tai-khoan",
        title: "Tạo tài khoản mới",
        where: "Quản lý › Tài khoản",
        when: "Khi có học sinh, phụ huynh hoặc giáo viên mới.",
        steps: [
          "Bấm nút dấu + ở góc trên bên phải.",
          "Chọn **Học sinh**, **Phụ huynh** hoặc **Giáo viên**, rồi chọn cơ sở.",
          "Điền họ tên, email và số điện thoại. Với phụ huynh, điền thêm **Email học sinh (con)** để nối sẵn với con.",
          "Bấm **Tạo tài khoản**.",
          "Bấm **Chia sẻ / sao chép** để gửi mật khẩu tạm cho đúng người, rồi bấm **Đã giao, đóng**.",
        ],
        notes: [
          "Mật khẩu tạm chỉ hiện một lần. Lỡ đóng thì xem bài Cấp lại mật khẩu.",
          "Người dùng phải đổi mật khẩu ở lần đăng nhập đầu tiên.",
        ],
        keywords: "thêm học sinh, thêm phụ huynh, thêm giáo viên, mật khẩu tạm",
        open: ACCOUNTS,
      },
      {
        id: "nhap-excel",
        title: "Nhập nhiều tài khoản từ Excel",
        web: "Tài khoản",
        when: "Khi cần tạo cả danh sách đầu khoá.",
        steps: [
          "Bấm **Nhập từ Excel**, chọn loại người dùng và cơ sở.",
          "Bấm **Tải file mẫu** rồi điền danh sách vào file đó.",
          "Chọn file đã điền, bấm **Nhập người dùng**.",
          "Xem kết quả từng dòng. Dòng nào lỗi thì sửa trong file rồi nhập lại dòng đó.",
        ],
        notes: ["Giữ nguyên tên cột trong file mẫu. Chỉ nhận file .xlsx, tối đa 5 MB."],
        keywords: "import, danh sách, hàng loạt",
      },
      {
        id: "cap-lai-mat-khau",
        title: "Cấp lại mật khẩu",
        where: "Quản lý › Tài khoản",
        when: "Khi người dùng quên mật khẩu và gọi cho trung tâm.",
        steps: [
          "Tìm người dùng theo tên, email hoặc số điện thoại, rồi bấm vào tên.",
          "Bấm **Cấp lại mật khẩu**, rồi bấm **Cấp lại** để xác nhận.",
          "Gửi mật khẩu tạm mới cho đúng người đó, rồi bấm **Đã giao, đóng**.",
        ],
        notes: [
          "Gọi lại số điện thoại đã lưu để chắc là đúng người trước khi gửi.",
          "Mật khẩu cũ hết hiệu lực ngay.",
          "Người dùng đã gửi yêu cầu từ màn đăng nhập thì làm ở mục Yêu cầu, xem bài Xử lý yêu cầu quên mật khẩu.",
        ],
        keywords: "quên mật khẩu, mật khẩu tạm, không đăng nhập được",
        open: ACCOUNTS,
      },
      {
        id: "khoa-tai-khoan",
        title: "Khoá hoặc mở khoá tài khoản",
        where: "Quản lý › Tài khoản",
        when: "Khi một người nghỉ hẳn, hoặc quay lại sau khi đã bị khoá.",
        steps: [
          "Tìm người dùng rồi bấm vào tên.",
          "Bấm **Khoá tài khoản** rồi xác nhận. Người đang bị khoá thì bấm **Mở khoá**.",
        ],
        notes: [
          "Người bị khoá không đăng nhập được. Dữ liệu học tập và học phí vẫn còn.",
          "Tài khoản tự đăng ký có nhãn **Chờ duyệt**: mở ra rồi bấm **Duyệt tài khoản**.",
        ],
        keywords: "chặn, nghỉ việc, nghỉ học, duyệt tài khoản",
        open: ACCOUNTS,
      },
      {
        id: "trang-thai-hoc",
        title: "Cho học sinh bảo lưu, nghỉ học hoặc học lại",
        where: "Quản lý › Tài khoản",
        when: "Khi một em tạm dừng, nghỉ hẳn, học xong hoặc quay lại học.",
        steps: [
          "Bấm **Học sinh** để lọc, rồi bấm vào tên em.",
          "Ở phần **Trạng thái học**, bấm **Đổi trạng thái**.",
          "Chọn **Bảo lưu**, **Nghỉ học** hoặc **Hoàn thành**, rồi chọn ngày và lý do. Bảo lưu thì chọn thêm ngày hẹn quay lại.",
          "Xem phần **Khoản chưa đóng**. Tháng đã học thì chọn **Giữ nguyên**, **Theo buổi đã học** hoặc **Huỷ**.",
          "Bấm nút xác nhận ở cuối màn.",
          "Em quay lại thì bấm **Cho học lại**, rồi thêm em vào lớp ở mục Khóa học.",
        ],
        notes: [
          "Em rời mọi lớp đang học. Trung tâm không giữ chỗ khi bảo lưu.",
          "Cho rời riêng một lớp thì làm trên web: mục Lớp học, nút Học sinh, Cho rời lớp.",
          "Tài khoản vẫn đăng nhập được để xem lại điểm và chuyên cần. Muốn chặn đăng nhập thì khoá tài khoản.",
          "Có khoản đang chờ xác nhận tiền mặt thì xử lý ở mục Thanh toán trước.",
          "Phụ huynh không thấy lý do và ghi chú.",
        ],
        keywords: "bảo lưu, nghỉ học, hoàn thành, học lại, rời lớp, tạm dừng",
        open: ACCOUNTS,
      },
      {
        id: "lien-ket-con",
        title: "Nối phụ huynh với con",
        web: "Tài khoản",
        when: "Khi phụ huynh đã có tài khoản nhưng chưa thấy con. Phụ huynh chỉ xem được lịch, điểm và học phí của con đã nối.",
        steps: [
          "Chọn tab **Phụ huynh**, bấm **Chi tiết** ở phụ huynh cần sửa.",
          "Ở phần **Con đã liên kết**, bấm **Thêm con**.",
          "Tìm học sinh theo tên hoặc mã, chọn đúng em rồi xác nhận.",
        ],
        notes: [
          "So mã học sinh trước khi chọn, vì có thể trùng tên.",
          "Phụ huynh chưa có tài khoản thì tạo ngay trong ứng dụng và điền email của con.",
        ],
        keywords: "liên kết, phụ huynh không thấy con, thêm con",
      },
    ],
  },
  {
    title: "Lớp học",
    icon: "book",
    guides: [
      {
        id: "tao-lop",
        title: "Tạo lớp học",
        where: "Quản lý › Khóa học",
        when: "Khi mở lớp mới. Cần có cơ sở và giáo viên trước.",
        steps: [
          "Bấm nút dấu + ở góc dưới bên phải.",
          "Chọn cơ sở, môn học và khối lớp. Tên lớp tự điền theo môn và khối.",
          "Chọn giáo viên, sĩ số tối đa, **Ngày bắt đầu** và **Ngày kết thúc**.",
          "Ở phần **Lịch học**, bấm nút dấu + rồi chọn thứ và giờ học. Lớp học mấy buổi một tuần thì thêm bấy nhiêu dòng.",
          "Bấm **Tạo lớp học**.",
        ],
        notes: ["Lịch cố định tự hiện ở Lịch dạy học và ở màn của giáo viên, học sinh, phụ huynh."],
        keywords: "mở lớp, khóa học, thêm lớp",
        open: CLASSES,
      },
      {
        id: "them-hoc-sinh",
        title: "Thêm học sinh vào lớp",
        where: "Quản lý › Khóa học",
        when: "Khi xếp lớp cho học sinh đã có tài khoản.",
        steps: [
          "Ở lớp cần thêm, bấm **Chi tiết**.",
          "Bấm **Chi tiết học sinh**, rồi bấm **Thêm học sinh**.",
          "Tìm theo tên hoặc email, bấm vào đúng em.",
          "Xem phần **Khoản thu sẽ tạo**. Cần tính khác cho riêng em này thì đổi ở **Học phí tháng này**.",
          "Đúng số tiền thì bấm **Thêm vào lớp**.",
        ],
        notes: [
          "Em đang bảo lưu hoặc đã nghỉ thì tự chuyển về **Đang học** khi được thêm vào lớp.",
          "Thêm cả danh sách một lúc thì làm trên web: mục Lớp học, nút Nhập từ Excel.",
        ],
        keywords: "xếp lớp, ghi danh, học phí giữa kỳ, học lại",
        open: CLASSES,
      },
      {
        id: "sua-lop",
        title: "Sửa lớp và cách tính học phí giữa kỳ",
        where: "Quản lý › Khóa học",
        when: "Khi lớp đổi tên, đổi sĩ số, hoặc đổi cách thu học phí của em vào lớp giữa tháng.",
        steps: ["Ở lớp cần sửa, bấm **Sửa**.", "Sửa **Tên lớp**, **Sĩ số tối đa** hoặc **Mô tả**.", "Ở phần **Khi học sinh vào lớp giữa kỳ**, chọn **Thu đủ**, **Theo số buổi còn lại** hoặc **Không thu kỳ này**.", "Bấm **Lưu thay đổi**."],
        notes: ["Cách tính mới chỉ áp dụng cho em vào lớp từ lúc đó. Khoản thu đã có không đổi.", "Đổi giáo viên hoặc lịch cố định thì làm trên web, xem bài Đổi lịch cố định hoặc giáo viên."],
        keywords: "cập nhật lớp, đổi tên, học phí giữa kỳ",
        open: CLASSES,
      },
      {
        id: "doi-lich-co-dinh",
        title: "Đổi lịch cố định hoặc giáo viên của lớp",
        web: "Lớp học",
        when: "Khi lớp đổi hẳn ngày, giờ học hoặc đổi giáo viên phụ trách.",
        steps: [
          "Ở lớp cần đổi, bấm **Sửa**.",
          "Đổi giáo viên, hoặc sửa thứ, giờ và phòng trong lịch học.",
          "Bấm **Cập nhật**. Đổi lịch thì màn hình ghi số người sẽ nhận báo, xem lại rồi bấm **Lưu và báo lịch mới**.",
        ],
        notes: [
          "Lịch mới có hiệu lực ngay khi lưu. Học sinh, phụ huynh và giáo viên của lớp tự nhận thông báo có lịch cũ và lịch mới, không cần soạn riêng.",
          "Chỉ đổi một buổi thì cho lớp nghỉ buổi đó rồi xếp một buổi học bù.",
        ],
        keywords: "dời lịch, đổi giờ, thay giáo viên, báo lịch mới",
      },
      {
        id: "bot-hoc-sinh",
        title: "Chuyển lớp hoặc cho học sinh rời lớp",
        web: "Lớp học",
        when: "Khi một em chuyển sang lớp khác hoặc nghỉ học lớp này.",
        steps: [
          "Ở lớp của em, bấm **Học sinh**.",
          "Muốn chuyển: bấm **Chuyển lớp** ở em đó, chọn lớp mới rồi bấm **Gửi & mở tab Chuyển lớp**.",
          "Muốn cho rời lớp: bấm **Cho rời lớp** ở em đó, chọn ngày và lý do, xem các khoản chưa đóng rồi bấm **Cho rời lớp**.",
        ],
        notes: ["Gửi yêu cầu chuyển lớp xong thì duyệt được ngay trong ứng dụng, xem bài Duyệt chuyển lớp."],
        keywords: "xoá học sinh, nghỉ học, đổi lớp, rời lớp",
      },
      {
        id: "duyet-chuyen-lop",
        title: "Duyệt chuyển lớp",
        where: "Quản lý › Chuyển lớp",
        when: "Khi có yêu cầu chuyển lớp đang chờ.",
        steps: [
          "Xem tên học sinh, **Lớp nguồn** và **Lớp đích**.",
          "Bấm **Duyệt** hoặc **Từ chối**, rồi xác nhận.",
          "Có nhiều yêu cầu thì bấm **Chọn tất cả chờ duyệt** rồi duyệt một lần.",
        ],
        notes: ["Chỉ khi duyệt, học sinh mới được chuyển sang lớp mới."],
        keywords: "đổi lớp",
        open: { label: "Mở Chuyển lớp", to: "/(tabs)/admin/class-transfer" },
      },
    ],
  },
  {
    title: "Lịch học",
    icon: "calendar",
    guides: [
      {
        id: "nghi-mot-buoi",
        title: "Cho lớp nghỉ một buổi",
        where: "Quản lý › Lịch dạy học",
        when: "Khi lớp nghỉ lễ, giáo viên bận hoặc trung tâm mất điện.",
        steps: [
          "Chọn ngày có buổi học, rồi bấm vào buổi của lớp.",
          "Bấm **Nghỉ buổi này**.",
          "Ghi **Lý do nghỉ**, rồi bấm **Cho nghỉ**.",
        ],
        notes: [
          "Học sinh, phụ huynh và giáo viên đều nhận thông báo kèm lý do.",
          "Bấm nhầm thì mở lại buổi đó và bấm **Khôi phục buổi**.",
          "Chỉ làm được trước giờ học.",
        ],
        keywords: "huỷ buổi, nghỉ lễ, khôi phục buổi",
        open: SCHEDULE,
      },
      {
        id: "hoc-bu",
        title: "Xếp buổi học bù hoặc kiểm tra",
        where: "Quản lý › Lịch dạy học",
        when: "Khi cần thêm một buổi ngoài lịch cố định.",
        steps: [
          "Bấm nút dấu + ở góc dưới bên phải.",
          "Ở **Loại buổi học**, chọn **Học bù** hoặc **Kiểm tra**.",
          "Điền tiêu đề, chọn cơ sở, lớp và giáo viên.",
          "Chọn ngày, giờ bắt đầu, giờ kết thúc, rồi bấm **Tạo buổi học**.",
        ],
        notes: [
          "Tạo xong là buổi học hiện ngay trong lịch của giáo viên, học sinh và phụ huynh.",
          "Tạo nhầm thì bấm vào buổi đó và bấm **Xoá buổi học này**.",
        ],
        keywords: "buổi học bất thường, dạy bù, thêm buổi",
        open: SCHEDULE,
      },
      {
        id: "duyet-buoi",
        title: "Duyệt buổi học đang chờ",
        web: "Lịch dạy học",
        when: "Khi giáo viên xin dạy bù hoặc xin đổi giờ một buổi.",
        steps: [
          "Ở phần **Buổi chờ duyệt**, xem lớp, ngày giờ và phòng.",
          "Bấm **Duyệt** hoặc **Từ chối**.",
        ],
        notes: [
          "Buổi xin đổi giờ: nút duyệt ghi **Duyệt và báo lịch mới**. Duyệt xong, học sinh, phụ huynh và giáo viên của lớp tự nhận thông báo có giờ cũ và giờ mới.",
          "Nếu giáo viên trùng giờ với buổi khác, màn hình sẽ báo. Hãy dời giờ hoặc từ chối.",
        ],
        keywords: "buổi bù, chờ duyệt, yêu cầu của giáo viên",
      },
    ],
  },
  {
    title: "Điểm danh",
    icon: "checkbox",
    guides: [
      {
        id: "xem-diem-danh",
        title: "Xem điểm danh của một lớp",
        where: "Quản lý › Điểm danh",
        when: "Khi cần kiểm tra lớp đã điểm danh chưa và em nào vắng.",
        steps: [
          "Ở **Theo lớp**, chọn ngày cần xem.",
          "Tìm lớp, rồi bấm **Xem chi tiết**.",
          "Muốn xem theo từng buổi trong tuần thì chọn **Theo buổi học**.",
        ],
        keywords: "vắng, có mặt, đi muộn",
        open: ATTENDANCE,
      },
      {
        id: "sua-diem-danh",
        title: "Sửa điểm danh của một em",
        web: "Điểm danh",
        when: "Khi giáo viên chọn nhầm, hoặc buổi đã khoá (30 phút sau giờ tan) nên giáo viên không sửa được.",
        steps: [
          "Chọn ngày và mở buổi điểm danh của lớp cần sửa.",
          "Ở em cần sửa, bấm **Sửa** và chọn trạng thái đúng.",
          "Ghi lý do rồi bấm **Lưu thay đổi**.",
        ],
        notes: [
          "\"Có phép\" chỉ có khi đơn xin nghỉ đã được duyệt.",
          "Mọi lần sửa đều lưu lại tên người sửa và lý do.",
        ],
        keywords: "chấm nhầm, quá giờ, khoá sửa",
      },
      {
        id: "canh-bao-vang",
        title: "Gọi phụ huynh của em hay vắng",
        where: "Quản lý › Điểm danh",
        when: "Hằng tuần, để biết sớm em nào đang nghỉ nhiều.",
        steps: [
          "Bấm dòng **Cảnh báo vắng** ở đầu màn.",
          "Xem số buổi vắng của từng em.",
          "Bấm **Gọi PH** để gọi cho phụ huynh.",
        ],
        notes: ["Em nào ghi **Chưa có SĐT PH** thì chưa gọi được. Thêm số điện thoại cho phụ huynh trên web, mục Tài khoản."],
        keywords: "nghỉ nhiều, nguy cơ, gọi điện",
        open: { label: "Mở Cảnh báo vắng", to: "/attendance/alerts" },
      },
    ],
  },
  ...officeTopics,
  accountTopic,
];
