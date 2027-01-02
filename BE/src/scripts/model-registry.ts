/**
 * Danh sách mọi model Mongoose mà app đăng ký (MongooseModule.forFeature).
 * Dùng cho script chuẩn hoá dữ liệu và kiểm thử chặn tái phát (BE-15).
 * Kiểm thử e2e model-registry.e2e-spec.ts báo lỗi nếu app đăng ký model mới mà quên thêm vào đây.
 */
import type { Schema } from 'mongoose';
import { AnnouncementSchema } from '../announcements/schemas/announcement.schema';
import { ApprovalRequestSchema } from '../approvals/schemas/approval-request.schema';
import { AssessmentSchema } from '../assessments/schemas/assessment.schema';
import { AssignmentSchema } from '../assignments/schemas/assignment.schema';
import { AttendanceSchema } from '../attendance/schemas/attendance.schema';
import { BranchSchema } from '../branches/schemas/branch.schema';
import { ClassSchema } from '../classes/schemas/class.schema';
import { ClassPaymentRequestSchema } from '../payment-requests/schemas/class-payment-request.schema';
import { CounterSchema } from '../common/counters/counter.schema';
import { DocumentSchema } from '../documents/schemas/document.schema';
import { EvaluationPeriodSchema } from '../feedback/schemas/evaluation-period.schema';
import { ExpenseSchema } from '../expenses/schemas/expense.schema';
import { FeedbackSchema } from '../feedback/schemas/feedback.schema';
import { GoalSchema } from '../goals/schemas/goal.schema';
import { GradeSchema } from '../grades/schemas/grade.schema';
import { GradingSheetSchema } from '../grades/schemas/grading-sheet.schema';
import { IncidentSchema } from '../incidents/schemas/incident.schema';
import { InviteTokenSchema } from '../invites/schemas/invite-token.schema';
import { InvoiceSchema } from '../tuition/schemas/invoice.schema';
import { LoginAttemptSchema } from '../auth/login-attempts/login-attempt.schema';
import { MaintenanceSchema } from '../maintenance/schemas/maintenance.schema';
import { MessageSchema } from '../chat/schemas/message.schema';
import { NotificationSchema } from '../notifications/schemas/notification.schema';
import { OrderSchema } from '../orders/schemas/order.schema';
import { PaymentSchema } from '../payments/schemas/payment.schema';
import { PaymentTransactionSchema } from '../payments/schemas/payment-transaction.schema';
import { PushTokenSchema } from '../push/schemas/push-token.schema';
import { RefreshSessionSchema } from '../auth/refresh-sessions/refresh-session.schema';
import { ScholarshipSettingsSchema } from '../scholarships/schemas/scholarship-settings.schema';
import { EnrollmentHistorySchema } from '../classes/schemas/enrollment-history.schema';
import { SessionSchema } from '../sessions/schemas/session.schema';
import { StudentScholarshipsSchema } from '../scholarships/schemas/student-scholarships.schema';
import { StudentPaymentRequestSchema } from '../payment-requests/schemas/student-payment-request.schema';
import { SubmissionSchema } from '../submissions/schemas/submission.schema';
import { SubmissionFileSchema } from '../submissions/schemas/submission-file.schema';
import { TeacherPayoutSchema } from '../finance/schemas/teacher-payout.schema';
import { UserSchema } from '../users/schemas/user.schema';
import { LeaveImageSchema } from '../leave-requests/schemas/leave-image.schema';
import { LeaveRequestSchema } from '../leave-requests/schemas/leave-request.schema';

export interface RegisteredModel {
  /** Tên model đúng như MongooseModule.forFeature({ name }) */
  name: string;
  schema: Schema;
}

export const MODEL_REGISTRY: RegisteredModel[] = [
  { name: 'Announcement', schema: AnnouncementSchema },
  { name: 'ApprovalRequest', schema: ApprovalRequestSchema },
  { name: 'Assessment', schema: AssessmentSchema },
  { name: 'Assignment', schema: AssignmentSchema },
  { name: 'Attendance', schema: AttendanceSchema },
  { name: 'Branch', schema: BranchSchema },
  { name: 'ClassEntity', schema: ClassSchema },
  { name: 'ClassPaymentRequest', schema: ClassPaymentRequestSchema },
  { name: 'Counter', schema: CounterSchema },
  { name: 'DocumentEntity', schema: DocumentSchema },
  { name: 'EnrollmentHistory', schema: EnrollmentHistorySchema },
  { name: 'EvaluationPeriod', schema: EvaluationPeriodSchema },
  { name: 'Expense', schema: ExpenseSchema },
  { name: 'Feedback', schema: FeedbackSchema },
  { name: 'Goal', schema: GoalSchema },
  { name: 'Grade', schema: GradeSchema },
  { name: 'GradingSheet', schema: GradingSheetSchema },
  { name: 'Incident', schema: IncidentSchema },
  { name: 'InviteToken', schema: InviteTokenSchema },
  { name: 'Invoice', schema: InvoiceSchema },
  { name: 'LeaveImage', schema: LeaveImageSchema },
  { name: 'LeaveRequest', schema: LeaveRequestSchema },
  { name: 'LoginAttempt', schema: LoginAttemptSchema },
  { name: 'Maintenance', schema: MaintenanceSchema },
  { name: 'Message', schema: MessageSchema },
  { name: 'Notification', schema: NotificationSchema },
  { name: 'Order', schema: OrderSchema },
  { name: 'Payment', schema: PaymentSchema },
  { name: 'PaymentTransaction', schema: PaymentTransactionSchema },
  { name: 'PushToken', schema: PushTokenSchema },
  { name: 'RefreshSession', schema: RefreshSessionSchema },
  { name: 'ScholarshipSettings', schema: ScholarshipSettingsSchema },
  { name: 'Session', schema: SessionSchema },
  { name: 'StudentPaymentRequest', schema: StudentPaymentRequestSchema },
  { name: 'StudentScholarships', schema: StudentScholarshipsSchema },
  { name: 'Submission', schema: SubmissionSchema },
  { name: 'SubmissionFile', schema: SubmissionFileSchema },
  { name: 'TeacherPayout', schema: TeacherPayoutSchema },
  { name: 'User', schema: UserSchema },
];
