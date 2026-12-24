import { GRADE_CATEGORY_LABELS, type GradeCategory } from "../services/grading.service";

/**
 * Category of a grade record from GET /grades/student/:id. Sheet grades carry
 * it on the populated gradingSheetId; manual grades store it on the record
 * itself (gradingSheetId empty). BE enum: test_15p | test_30p | giua_ky |
 * cuoi_ky | khac.
 */
export function gradeCategoryOf(g: {
  gradingSheetId?: { category?: string } | null;
  category?: string | null;
}): GradeCategory {
  const cat = g.gradingSheetId?.category || g.category || "";
  // Unknown codes (old data) join "khac" so there is one "Khác" group.
  return Object.prototype.hasOwnProperty.call(GRADE_CATEGORY_LABELS, cat) ? (cat as GradeCategory) : "khac";
}

export function gradeCategoryLabel(cat: string): string {
  return GRADE_CATEGORY_LABELS[cat as GradeCategory] ?? GRADE_CATEGORY_LABELS.khac;
}
