import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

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
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <Card className="max-w-2xl w-full max-h-[80vh] overflow-y-auto p-6">
        <h2 className="text-xl font-bold mb-4">📊 Chi tiết trạng thái đóng tiền</h2>

        <div className="grid grid-cols-3 gap-4 mb-4">
          <div className="bg-gray-100 rounded-lg p-3 text-center">
            <p className="text-2xl font-bold">{data.total}</p>
            <p className="text-sm text-gray-500">Tổng</p>
          </div>
          <div className="bg-green-100 rounded-lg p-3 text-center">
            <p className="text-2xl font-bold text-green-700">{data.paid}</p>
            <p className="text-sm text-green-600">Đã đóng</p>
          </div>
          <div className="bg-yellow-100 rounded-lg p-3 text-center">
            <p className="text-2xl font-bold text-yellow-700">{data.pending}</p>
            <p className="text-sm text-yellow-600">Chờ đóng</p>
          </div>
        </div>

        <div className="border rounded-lg overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-4 py-2 text-left">MSHS</th>
                <th className="px-4 py-2 text-left">Học sinh</th>
                <th className="px-4 py-2 text-right">Số tiền</th>
                <th className="px-4 py-2 text-center">Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              {data.students.map((s) => (
                <tr key={s._id} className="border-t">
                  <td className="px-4 py-2 font-mono text-xs text-blue-600">{s.studentCode || "-"}</td>
                  <td className="px-4 py-2">
                    <p className="font-medium">{s.studentName}</p>
                  </td>
                  <td className="px-4 py-2 text-right">
                    {s.finalAmount.toLocaleString("vi-VN")} đ
                    {s.discountAmount > 0 && (
                      <span className="text-xs text-green-700 block">
                        Học bổng{s.scholarshipPercent > 0 && ` ${s.scholarshipPercent}%`}: -
                        {s.discountAmount.toLocaleString("vi-VN")} đ
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2 text-center">
                    {s.status === "paid" ? (
                      <span className="text-green-600">✓ Đã đóng</span>
                    ) : (
                      <span className="text-yellow-600">⏳ Chờ</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <Button className="w-full mt-4" onClick={onClose}>
          Đóng
        </Button>
      </Card>
    </div>
  );
}
