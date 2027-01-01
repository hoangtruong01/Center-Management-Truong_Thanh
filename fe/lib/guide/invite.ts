// Mỗi tài khoản một ô riêng trên trình duyệt này.
const storageKey = (userId: string) => `guide-invite-closed:${userId}`;

export function isInviteClosed(userId: string): boolean {
  try {
    return localStorage.getItem(storageKey(userId)) !== null;
  } catch {
    // Trình duyệt chặn lưu: không mời, vì bấm "Để sau" cũng không nhớ được.
    return true;
  }
}

export function closeInvite(userId: string) {
  try {
    localStorage.setItem(storageKey(userId), "1");
  } catch {
    // Không lưu được thì lần sau isInviteClosed cũng không đọc được.
  }
}
