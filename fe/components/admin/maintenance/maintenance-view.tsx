"use client";

import { useEffect, useState } from "react";
import { CircleCheck, History, Lock, Power, Wrench } from "lucide-react";
import ContentForm from "@/components/admin/maintenance/content-form";
import StartDialog from "@/components/admin/maintenance/start-dialog";
import { useStop } from "@/components/admin/maintenance/use-stop";
import { LoadFailed, OverviewCard, OverviewLoading, OverviewNote, OverviewRow, Tag } from "@/components/overview/overview-ui";
import { Button } from "@/components/ui/button";
import { Icon, IconTile } from "@/components/ui/icon";
import {
  loadMaintenance,
  momentOf,
  rangeOf,
  useAdminMaintenance,
  type AdminMaintenance,
  type MaintenanceContent,
  type MaintenanceRun,
} from "@/lib/admin/maintenance";
import { useMaintenanceDraft } from "@/lib/admin/maintenance-draft";
import { useMaintenance } from "@/lib/maintenance";

const EFFECTS = [
  { icon: Lock, text: "Giáo viên, học sinh, phụ huynh không dùng được web và app" },
  { icon: Lock, text: "Ai đang mở sẵn sẽ chuyển sang màn bảo trì trong vòng 1 phút" },
  { icon: Lock, text: "Trang giới thiệu cũng hiện màn bảo trì kèm hotline" },
  { icon: CircleCheck, text: "Admin vẫn đăng nhập và làm việc được" },
  { icon: CircleCheck, text: "Tiền phụ huynh đã chuyển trước đó vẫn được ghi nhận" },
];

export default function MaintenanceView() {
  const { data, error } = useAdminMaintenance();
  const { enabled } = useMaintenance();

  // Quản trị viên khác vừa bật hoặc tắt thì lấy lại người bật, giờ bật và các lần bảo trì.
  useEffect(() => {
    void loadMaintenance();
  }, [enabled]);

  if (!data) {
    return (
      <section aria-label="Trạng thái bảo trì" className="overflow-hidden rounded-[20px] bg-white">
        {error ? (
          <LoadFailed onRetry={loadMaintenance}>{error}</LoadFailed>
        ) : (
          <OverviewLoading>Đang tải trạng thái bảo trì...</OverviewLoading>
        )}
      </section>
    );
  }

  return <LoadedView data={data} />;
}

function LoadedView({ data }: { data: AdminMaintenance }) {
  const draft = useMaintenanceDraft(data);
  const [starting, setStarting] = useState<MaintenanceContent | null>(null);

  return (
    <div className="space-y-4">
      <StatusCard data={data} onStart={() => setStarting(draft.read())} />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <ContentForm draft={draft} />
        <EffectsCard />
      </div>

      <OverviewCard title="Các lần bảo trì">
        {data.history.length === 0 ? (
          <OverviewNote>Chưa bảo trì lần nào.</OverviewNote>
        ) : (
          <ul>
            {data.history.map((run) => (
              <RunRow key={run.id} run={run} />
            ))}
          </ul>
        )}
      </OverviewCard>

      {starting && <StartDialog content={starting} onClose={() => setStarting(null)} />}
    </div>
  );
}

function StatusCard({ data, onStart }: { data: AdminMaintenance; onStart: () => void }) {
  const { stop, isStopping } = useStop();
  return (
    <section
      aria-labelledby="trang-thai-bao-tri"
      className="flex flex-wrap items-center gap-3 rounded-[20px] bg-white p-4 lg:px-5"
    >
      <IconTile icon={data.enabled ? Wrench : CircleCheck} tone={data.enabled ? "amber" : "green"} />
      <div className="min-w-0 flex-1 basis-52">
        <h2 id="trang-thai-bao-tri" className="text-lg font-extrabold text-gray-900">
          {data.enabled ? "Hệ thống đang bảo trì" : "Hệ thống đang hoạt động"}
        </h2>
        <p className="text-sm text-gray-600">
          {data.enabled
            ? [data.startedAt && `Bật lúc ${momentOf(data.startedAt)}`, data.startedBy?.name].filter(Boolean).join(" · ")
            : "Mọi người dùng bình thường"}
        </p>
      </div>
      {data.enabled ? (
        <Button type="button" className="min-h-10 max-sm:w-full" aria-disabled={isStopping} onClick={stop}>
          <Icon icon={Power} flat />
          Tắt bảo trì
        </Button>
      ) : (
        <Button type="button" variant="destructive" className="min-h-10 max-sm:w-full" onClick={onStart}>
          <Icon icon={Wrench} flat />
          Bật bảo trì
        </Button>
      )}
    </section>
  );
}

function EffectsCard() {
  return (
    <section aria-labelledby="khi-bat-bao-tri" className="rounded-[20px] bg-white p-4 lg:p-5">
      <h2 id="khi-bat-bao-tri" className="text-[17px] font-extrabold text-gray-900">
        Khi bật bảo trì
      </h2>
      <ul className="mt-3 space-y-3 text-sm text-gray-900">
        {EFFECTS.map(({ icon, text }) => (
          <li key={text} className="flex gap-2.5">
            <Icon icon={icon} flat className={icon === Lock ? "mt-px text-amber-700" : "mt-px text-green-700"} />
            {text}
          </li>
        ))}
      </ul>
    </section>
  );
}

function RunRow({ run }: { run: MaintenanceRun }) {
  const { startedBy, endedBy } = run;
  const people =
    endedBy && endedBy.id !== startedBy?.id
      ? `${startedBy?.name ?? "Quản trị viên"} bật, ${endedBy.name} tắt`
      : (startedBy?.name ?? "Quản trị viên");
  return (
    <OverviewRow
      lead={<IconTile icon={History} flat tone={run.endedAt ? "gray" : "amber"} />}
      title={rangeOf(run)}
      detail={people}
    >
      <Tag tone={run.endedAt ? "gray" : "amber"}>{run.endedAt ? "Đã xong" : "Đang bảo trì"}</Tag>
    </OverviewRow>
  );
}
