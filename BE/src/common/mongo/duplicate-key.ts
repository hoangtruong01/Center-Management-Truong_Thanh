/** Lỗi MongoDB trùng khoá unique (E11000). */
export function isDuplicateKeyError(err: unknown): boolean {
  return (err as { code?: unknown } | null)?.code === 11000;
}

/**
 * Upsert song song trên cùng khoá unique có thể ném E11000 cho request về sau;
 * thử lại 1 lần thì bản ghi đã có, chạy nhánh cập nhật.
 */
export async function retryOnDuplicateKey<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (!isDuplicateKeyError(err)) throw err;
    return run();
  }
}
