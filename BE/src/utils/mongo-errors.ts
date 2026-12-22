/** Lỗi trùng khoá unique của MongoDB (E11000), kể cả khi nằm trong BulkWriteError. */
export function isDuplicateKeyError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const e = error as {
    code?: number;
    writeErrors?: Array<{ code?: number; err?: { code?: number } }>;
  };
  if (e.code === 11000) return true;
  if (Array.isArray(e.writeErrors) && e.writeErrors.length > 0) {
    return e.writeErrors.every(
      (w) => w?.code === 11000 || w?.err?.code === 11000,
    );
  }
  return false;
}
