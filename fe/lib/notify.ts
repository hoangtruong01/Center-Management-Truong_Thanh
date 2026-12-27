import { toast } from "react-toastify";

/** Thông báo nổi dùng chung. `ms`: thời gian hiện, để trống thì theo mức mặc định. */
export const notify = {
  success: (message: string, ms = 3000) => toast.success(message, { autoClose: ms }),
  error: (message: string, ms = 5000) => toast.error(message, { autoClose: ms }),
  warning: (message: string, ms = 3000) => toast.warning(message, { autoClose: ms }),
  info: (message: string, ms = 3000) => toast.info(message, { autoClose: ms }),
};
