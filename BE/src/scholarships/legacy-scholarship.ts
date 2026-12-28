import type { ScholarshipSettings } from './schemas/scholarship-settings.schema';
import type { ScholarshipItem } from './schemas/student-scholarships.schema';
import {
  type LegacyScholarshipFields,
  hasLegacyScholarship,
} from './scholarship-rules';

export const LEGACY_REASON = 'Chuyển từ dữ liệu cũ';

/**
 * Học bổng còn nằm trên hồ sơ, đổi sang dạng mới để mọi nơi tính như nhau. Mang chính id của học
 * sinh, giữ nguyên khi chuyển sang bản ghi riêng.
 */
export function legacyItems(
  user: LegacyScholarshipFields,
  settings: ScholarshipSettings,
): ScholarshipItem[] {
  if (!hasLegacyScholarship(user)) return [];
  const createdAt = user.createdAt ?? user._id.getTimestamp();
  const type = settings.types.find(
    (t) => t.legacyCode && t.legacyCode === user.scholarshipType,
  );
  return [
    {
      _id: user._id,
      typeId: type?._id ?? null,
      mode: 'percent',
      value: user.scholarshipPercent,
      fromPeriod: null,
      toPeriod: null,
      stoppedFrom: null,
      stoppedAt: null,
      stopReason: null,
      reason: LEGACY_REASON,
      createdAt,
      createdBy: null,
      history: [
        {
          action: 'convert',
          at: createdAt,
          by: null,
          reason: LEGACY_REASON,
          changes: [],
        },
      ],
    },
  ];
}
