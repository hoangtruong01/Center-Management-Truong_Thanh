import {
  FooterLink,
  OverviewCard,
  OverviewNote,
  OverviewRow,
  Tag,
} from "@/components/overview/overview-ui";
import { dayText, lessonTag, roomText, type DatedLesson } from "@/lib/overview/lessons";
import { joinText } from "@/lib/overview/text";

const MAX_ROWS = 4;

/** Các buổi sắp tới của học sinh hoặc của con đang chọn. */
export default function UpcomingLessons({
  title,
  lessons,
  scheduleHref,
}: {
  title: string;
  lessons: DatedLesson[];
  scheduleHref: string;
}) {
  return (
    <OverviewCard title={title} footer={<FooterLink href={scheduleHref}>Xem lịch cả tuần</FooterLink>}>
      {lessons.length === 0 ? (
        <OverviewNote>Không có buổi học nào trong 7 ngày tới.</OverviewNote>
      ) : (
        <ul>
          {lessons.slice(0, MAX_ROWS).map(({ date, lesson }) => {
            const tag = lessonTag(lesson);
            return (
              <OverviewRow
                key={lesson.key}
                time={lesson.startTime}
                title={lesson.className}
                detail={joinText(dayText(date), lesson.room && roomText(lesson.room))}
              >
                {tag && <Tag tone={tag.tone}>{tag.text}</Tag>}
              </OverviewRow>
            );
          })}
        </ul>
      )}
    </OverviewCard>
  );
}
