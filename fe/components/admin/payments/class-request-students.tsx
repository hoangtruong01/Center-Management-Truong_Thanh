import { StatStrip, Tag } from "@/components/overview/overview-ui";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export interface ClassRequestStudentsData {
  total: number;
  paid: number;
  pending: number;
  students: {
    _id: string;
    studentName: string;
    studentCode?: string;
    finalAmount: number;
    scholarshipPercent: number;
    discountAmount: number;
    status: string;
  }[];
}

/** Hộp xem từng học sinh của một khoản thu đã đóng hay chưa. */
export default function ClassRequestStudents({
  data,
  onClose,
}: {
  data: ClassRequestStudentsData;
  onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-2xl">
        <DialogHeader className="pr-10 text-left">
          <DialogTitle>Chi tiết trạng thái đóng tiền</DialogTitle>
        </DialogHeader>
        <div className="my-4 rounded-[20px] border border-gray-200">
          <StatStrip
            stats={[
              { label: "Tổng", value: data.total },
              { label: "Đã đóng", value: data.paid },
              { label: "Chờ đóng", value: data.pending },
            ]}
          />
        </div>

        <div
          role="region"
          aria-label="Học sinh trong khoản thu"
          tabIndex={0}
          className="overflow-x-auto rounded-lg border border-gray-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          <table className="w-full text-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-4 py-2 text-left">MSHS</th>
                <th className="px-4 py-2 text-left">Học sinh</th>
                <th className="px-4 py-2 text-right">Số tiền</th>
                <th className="whitespace-nowrap px-4 py-2 text-center">Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              {data.students.map((s) => (
                <tr key={s._id} className="border-t">
                  <td className="px-4 py-2 font-mono text-xs text-blue-600">{s.studentCode || "-"}</td>
                  <td className="px-4 py-2">
                    <p className="font-medium">{s.studentName}</p>
                  </td>
                  <td className="whitespace-nowrap px-4 py-2 text-right">
                    {s.finalAmount.toLocaleString("vi-VN")} đ
                    {s.discountAmount > 0 && (
                      <span className="text-xs text-green-700 block">
                        Học bổng{s.scholarshipPercent > 0 && ` ${s.scholarshipPercent}%`}: -
                        {s.discountAmount.toLocaleString("vi-VN")} đ
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2 text-center">
                    {s.status === "paid" ? (
                      <Tag tone="green">Đã đóng</Tag>
                    ) : (
                      <Tag tone="amber">Chờ đóng</Tag>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Đóng
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
