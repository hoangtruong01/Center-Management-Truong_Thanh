// Body for PATCH /classes/:id (UpdateClassDto = PartialType(CreateClassDto)).
// The server has no tuition field on a class: sending one is rejected (400)
// by forbidNonWhitelisted, so the edit form only sends these keys.

export const MSG_CLASS_NAME_REQUIRED = "Vui lòng nhập tên lớp";
export const MSG_CLASS_UPDATE_FAILED = "Không thể cập nhật lớp học";

export interface ClassEditForm {
  name: string;
  maxStudents: string;
  description: string;
}

export type ClassEditBody = {
  name: string;
  maxStudents: number;
  description: string;
};

export function classEditBody(form: ClassEditForm): ClassEditBody | null {
  const name = (form.name ?? "").trim();
  if (!name) return null;
  const max = parseInt(String(form.maxStudents ?? ""), 10);
  return {
    name,
    maxStudents: Number.isFinite(max) && max > 0 ? max : 30,
    description: form.description ?? "",
  };
}
