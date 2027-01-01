/** Learning status and past classes (ACC-06). Separate from the account status: nobody is signed out by it. */
export type LearningStatus = "active" | "paused" | "left" | "graduated";

/** Filter of the admin's list of students. */
export type LearningFilter = LearningStatus | "all";

/** GET /users/:id/learning-history. `reason` and `note` are only sent to an admin. */
export interface LearningEvent {
  type: "joined" | "left_class" | "status";
  at: string;
  classId?: string;
  className?: string;
  joinedAt?: string;
  reason?: string;
  note?: string;
  expectedReturnAt?: string;
  status?: LearningStatus;
}

/** GET /users/:id/past-classes */
export interface PastClass {
  enrollmentId: string;
  classId: string;
  className: string;
  /** Missing for a class that was removed or is old. */
  subject?: string | null;
  joinedAt?: string | null;
  leftAt?: string;
}

/** GET /users/:id/past-classes/:enrollmentId: up to the day of leaving, nothing newer. */
export interface PastClassResult {
  className: string;
  /** Missing for a class that was removed or is old. */
  subject?: string | null;
  joinedAt?: string | null;
  leftAt?: string;
  attendance?: { present: number; total: number };
  averageGrade?: number | null;
  grades: { title: string; date: string; score: number; maxScore: number }[];
}
