import type { PeriodStatus } from "@/lib/feedback/periods";

export interface EvaluationPeriod {
  _id: string;
  name: string;
  description?: string;
  startDate: string;
  endDate: string;
  branchId?:
    | {
        _id: string;
        name: string;
      }
    | string;
  status?: PeriodStatus;
  createdAt: string;
}

export interface ClassStatistic {
  classId: string;
  className: string;
  totalEvaluated: number;
  evaluationRate: number;
  teacherName: string;
  averageRating: number;
  totalStudents?: number;
}
