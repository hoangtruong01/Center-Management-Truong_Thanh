import { useCallback, useEffect, useRef, useState } from "react";
import api from "@/lib/api";
import { AccountStatus, StatusFilter } from "@/lib/accounts/status";
import type { LearningFilter, LearningStatus } from "@/lib/learning/types";
import { ListParams, SEARCH_WAIT_MS, searchParam, totalOf } from "@/lib/paging/page-list";
import { useDebounced, usePagedList } from "@/lib/paging/use-paged-list";

/**
 * Accounts of the admin screen, 50 at a time. Role, status and search are
 * applied by the server (GET /users?page=…); the numbers of the header and of
 * the status chips are totals of the server, not of the loaded pages.
 */
export type AccountRole = "student" | "parent" | "teacher" | "admin";
export type RoleFilter = AccountRole | "all";

const ROLES: AccountRole[] = ["student", "parent", "teacher", "admin"];
const STATUSES: AccountStatus[] = ["active", "locked", "pending"];
const LIST_FAILED = "Không thể tải danh sách người dùng";

const roleParam = (role: RoleFilter): ListParams => (role === "all" ? {} : { role });

/** Newest first: an account just created is on the first page. */
export const accountParams = (role: RoleFilter, status: StatusFilter, search: string, learning: LearningFilter = "all"): ListParams => ({
  sort: "-createdAt",
  ...roleParam(role),
  ...(status === "all" ? {} : { status }),
  ...(role === "student" && learning !== "all" ? { learningStatus: learning } : {}),
  ...searchParam(search),
});

const getUsers = async (params: Record<string, string | number>) =>
  (await api.get("/users", { params })).data;

export type Counts<K extends string> = Partial<Record<K, number>>;

/** One small request per key; a failed one has no number (shown as "—"). */
async function countEach<K extends string>(keys: K[], paramsOf: (key: K) => ListParams): Promise<Counts<K>> {
  const counts: Counts<K> = {};
  await Promise.all(
    keys.map(async (key) => {
      const data = await getUsers({ ...paramsOf(key), page: 1, limit: 1 }).catch(() => null);
      counts[key] = totalOf(data);
    }),
  );
  return counts;
}

export const countRoles = () => countEach(ROLES, roleParam);
export const countStatuses = (role: RoleFilter) =>
  countEach(STATUSES, (status) => ({ ...roleParam(role), status }));

/** Students by learning status, under the other filters; null with an older server. */
export async function countLearning(status: StatusFilter, search: string): Promise<Counts<LearningStatus> | null> {
  const { sort: _, ...params } = accountParams("student", status, search);
  const data = await getUsers({ ...params, page: 1, limit: 1 }).catch(() => null);
  const counts = data?.learningStatusCounts;
  return counts && typeof counts === "object" ? counts : null;
}

/** Undefined as soon as one of the numbers is missing. */
export function allRoles(roles: Counts<AccountRole>): number | undefined {
  let sum = 0;
  for (const role of ROLES) {
    const n = roles[role];
    if (n === undefined) return undefined;
    sum += n;
  }
  return sum;
}

export function useAccountList<T extends { _id: string }>(role: RoleFilter, status: StatusFilter, search: string, learning: LearningFilter = "all") {
  const settled = useDebounced(search, SEARCH_WAIT_MS);
  const list = usePagedList<T>(getUsers, [accountParams(role, status, settled, learning)], LIST_FAILED);

  const [roles, setRoles] = useState<Counts<AccountRole>>({});
  const [statuses, setStatuses] = useState<Counts<AccountStatus>>({});
  // Late numbers of an older load, or of another role, are dropped
  const [learningCounts, setLearningCounts] = useState<Counts<LearningStatus> | null>(null);
  const learningRun = useRef(0);
  const roleRun = useRef(0);
  const statusRun = useRef(0);

  const loadRoles = useCallback(async () => {
    const id = ++roleRun.current;
    const counts = await countRoles();
    if (id === roleRun.current) setRoles(counts);
  }, []);
  const loadStatuses = useCallback(async () => {
    const id = ++statusRun.current;
    const counts = await countStatuses(role);
    if (id === statusRun.current) setStatuses(counts);
  }, [role]);

  const loadLearning = useCallback(async () => {
    const id = ++learningRun.current;
    const counts = role === "student" ? await countLearning(status, settled) : null;
    if (id === learningRun.current) setLearningCounts(counts);
  }, [role, status, settled]);

  useEffect(() => {
    void loadLearning();
  }, [loadLearning]);
  useEffect(() => {
    void loadRoles();
  }, [loadRoles]);
  useEffect(() => {
    setStatuses({});
    void loadStatuses();
  }, [loadStatuses]);

  const total = allRoles(roles);
  return {
    ...list,
    roles,
    total,
    statuses: { ...statuses, all: role === "all" ? total : roles[role] } as Counts<StatusFilter>,
    /** null: nothing to filter by. */
    learningCounts,
    /** Everything again from page 1. False: the list could not be loaded. */
    reload() {
      void loadRoles();
      void loadStatuses();
      void loadLearning();
      return list.reload();
    },
  };
}
