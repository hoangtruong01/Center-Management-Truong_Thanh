/** Số hỗ trợ của trung tâm, cùng hai số trên app (EXPO_PUBLIC_CENTER_HOTLINE). */
export const HOTLINES = ["0943 459 221", "0982 938 316"];

export const telHref = (phone: string) => `tel:${phone.replaceAll(" ", "")}`;
