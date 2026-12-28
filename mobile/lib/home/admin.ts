/** What the home screen of an admin counts. */
import api from "@/lib/api";
import { countsText, type Counts } from "@/lib/approvals/requests";
import { classFillPercent, moneyText } from "@/lib/format/numbers";
import { lessonsOn, refId, sessionsOf, type DayLesson, type HomeClass, type RawSession } from "./day-lessons";
import { MAX_ROWS } from "./today";

const DAY_MS = 24 * 60 * 60 * 1000;
/** The same days as the web's table of lessons waiting for approval, so both numbers match. */
const PENDING_BACK_DAYS = 30;
const PENDING_AHEAD_DAYS = 60;

export interface Todo {
  count: number;
  detail: string;
}

type Amounts = { amount?: number }[];
const listOf = (data: unknown): unknown[] => (Array.isArray(data) ? data : []);

export async function loadPendingSessions(): Promise<Todo> {
  const day = (n: number) => new Date(Date.now() + n * DAY_MS).toISOString();
  const { data } = await api.get("/sessions/schedule", {
    params: { startDate: day(-PENDING_BACK_DAYS), endDate: day(PENDING_AHEAD_DAYS), status: "pending" },
  });
  // The app has no button for this yet
  return { count: listOf(data).length, detail: "Duyệt trên trang web" };
}

export async function loadPendingCash(): Promise<Todo> {
  const list = listOf((await api.get("/payments/cash/pending")).data) as Amounts;
  return { count: list.length, detail: `Tổng ${moneyText(list.reduce((sum, p) => sum + (p.amount ?? 0), 0))}` };
}

export async function loadOverdueFees(): Promise<Todo> {
  const { data } = await api.get("/payment-requests/class/summary");
  return { count: data?.overdueRequestCount ?? 0, detail: `Tổng ${moneyText(data?.overdueAmount)}` };
}

export const requestTodo = (counts: Counts): Todo => ({ count: counts.total, detail: countsText(counts) });

export interface BranchDay {
  /** None when the centre has one branch. */
  name?: string;
  lessons: DayLesson[];
}

/** One group per branch. More branches than rows: those without a class that day are left out. */
export function branchDays(day: Date, classes: HomeClass[], sessions: RawSession[], branches: { _id: string; name: string }[]): BranchDay[] {
  const known = new Set(branches.map((b) => b._id));
  const placed = new Set(classes.filter((c) => known.has(refId(c.branchId))).map((c) => c._id));
  const all = [
    ...branches.map((b) => ({ name: b.name, own: classes.filter((c) => refId(c.branchId) === b._id), rest: false })),
    { name: "Chưa gắn cơ sở", own: classes.filter((c) => !known.has(refId(c.branchId))), rest: true },
  ]
    .map(({ name, own, rest }) => {
      // A makeup of a class that is not listed belongs to no branch, and is still counted
      const mine = rest ? sessions.filter((s) => !placed.has(refId(s.classId))) : sessionsOf(sessions, own);
      return { name, used: own.length > 0, lessons: lessonsOn(day, { classes: own, sessions: mine }) };
    })
    .filter((g) => g.used || g.lessons.length > 0);
  const groups = all.map(({ name, lessons }) => ({ name: all.length > 1 ? name : undefined, lessons }));
  return groups.length > MAX_ROWS ? groups.filter((g) => g.lessons.length > 0) : groups;
}

const NEARLY = 80;
export interface FullClass {
  cls: HomeClass;
  count: number;
  max: number;
  percent: number;
}

/** Open classes with a size limit and few seats left, the fullest first. */
export const nearlyFull = (classes: (HomeClass & { isActive?: boolean })[]): FullClass[] =>
  classes
    .filter((c) => c.isActive !== false)
    .map((cls) => {
      const count = cls.studentIds?.length ?? 0;
      const max = cls.maxStudents ?? 0;
      return { cls, count, max, percent: classFillPercent(count, max) };
    })
    .filter((c) => c.max > 0 && c.count / c.max >= NEARLY / 100)
    .sort((a, b) => b.count / b.max - a.count / a.max)
    .slice(0, 3);

export interface MonthMoney {
  month: number;
  revenue: number;
  expense: number;
}

/** Months with money in or out. */
export function moneyByMonth(chart?: {
  revenueByMonth?: { month: number; amount: number }[];
  expenseByMonth?: { month: number; amount: number }[];
}): MonthMoney[] {
  const of = (list: { month: number; amount: number }[] | undefined, month: number) =>
    list?.find((x) => x.month === month)?.amount ?? 0;
  return Array.from({ length: 12 }, (_, i) => i + 1)
    .map((month) => ({ month, revenue: of(chart?.revenueByMonth, month), expense: of(chart?.expenseByMonth, month) }))
    .filter((m) => m.revenue > 0 || m.expense > 0);
}
