"use client";

import { useEffect, useReducer, useRef, useState } from "react";
import OverCapTab from "@/components/admin/scholarships/over-cap-tab";
import { Note } from "@/components/admin/scholarships/parts";
import RulesTab from "@/components/admin/scholarships/rules-tab";
import ScholarshipList from "@/components/admin/scholarships/scholarship-list";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { setUrlFilter, useUrlFilter } from "@/lib/paging/url-query";
import { useGet } from "@/lib/paging/use-get";
import type { ScholarshipSettings } from "@/lib/scholarships/api";
import { useOverCapCount } from "@/lib/scholarships/over-cap";

/** Kết quả vừa xong, hiện trên đầu các tab. */
export interface Outcome {
  text: string;
  warning?: string;
}

/** Tab trên đường dẫn (?tab=); không ghi thì là Học sinh có học bổng. */
const isOtherTab = (value: string): value is "rules" | "cap" => value === "rules" || value === "cap";

const TAB = "min-h-10 rounded-none border-b-2 border-transparent px-3 data-[state=active]:border-blue-600 data-[state=active]:shadow-none";

/** Học bổng (FIN-13): học sinh đang có, loại và quy tắc, khoản thu vượt trần chờ duyệt. */
export default function ScholarshipsView() {
  const tab = useUrlFilter("tab", isOtherTab) || "students";
  const overCap = useOverCapCount();
  const [version, reload] = useReducer((n: number) => n + 1, 0);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const settings = useGet<ScholarshipSettings>("/scholarships/settings", {}, version);

  // Bấm lưu ở cuối trang thì câu kết quả trên đầu có thể đang khuất.
  const outcomeBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    outcomeBox.current?.scrollIntoView({ block: "nearest" });
  }, [outcome]);

  const finish = (result: Outcome) => {
    setOutcome(result);
    reload();
  };

  return (
    <Tabs
      value={tab}
      onValueChange={(next) => {
        setOutcome(null);
        setUrlFilter({ tab: next === "students" ? "" : next, q: "", status: "", typeId: "" });
      }}
    >
      <TabsList className="gap-1 rounded-none border-b border-gray-200 bg-transparent p-0">
        <TabsTrigger value="students" className={TAB}>
          Học sinh có học bổng
        </TabsTrigger>
        <TabsTrigger value="rules" className={TAB}>
          Loại và quy tắc
        </TabsTrigger>
        <TabsTrigger value="cap" className={TAB}>
          Vượt trần, chờ duyệt ({overCap})
        </TabsTrigger>
      </TabsList>

      {outcome && (
        <div ref={outcomeBox} className="mt-4 scroll-mt-24 space-y-2">
          <Note tone="ok">{outcome.text}</Note>
          {outcome.warning && <Note tone="warn">{outcome.warning}</Note>}
        </div>
      )}

      <TabsContent value="students">
        <ScholarshipList settings={settings} version={version} onDone={finish} />
      </TabsContent>
      <TabsContent value="rules">
        <RulesTab settings={settings} onDone={finish} />
      </TabsContent>
      <TabsContent value="cap">
        <OverCapTab onDone={setOutcome} />
      </TabsContent>
    </Tabs>
  );
}
