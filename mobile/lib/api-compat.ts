/**
 * The backend validates bodies with `forbidNonWhitelisted`, so sending a field
 * an older server doesn't know yet (e.g. `platform`, `startTime`) fails with
 * 400 "property X should not exist". These helpers let a newer app talk to a
 * server that has not been deployed yet: retry once without the unknown fields.
 */

const messagesOf = (error: any): string[] => {
  const msg = error?.response?.data?.message;
  if (Array.isArray(msg)) return msg.map(String);
  return msg ? [String(msg)] : [];
};

/** Fields the server rejected as unknown, among `candidates`. */
export function rejectedUnknownFields(error: any, candidates: string[]): string[] {
  if (error?.response?.status !== 400) return [];
  const messages = messagesOf(error);
  return candidates.filter((field) =>
    messages.some((m) => m.includes(`property ${field} should not exist`)),
  );
}

/**
 * Run `send(body)`; if the server rejects any of `optionalFields` as unknown,
 * send again without them. Any other error is rethrown unchanged.
 */
export async function sendWithOptionalFields<T>(
  body: Record<string, any>,
  optionalFields: string[],
  send: (body: Record<string, any>) => Promise<T>,
): Promise<T> {
  try {
    return await send(body);
  } catch (error) {
    const rejected = rejectedUnknownFields(error, optionalFields);
    if (rejected.length === 0) throw error;
    const stripped = { ...body };
    rejected.forEach((f) => delete stripped[f]);
    return send(stripped);
  }
}
