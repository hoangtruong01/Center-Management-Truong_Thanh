/** Ảnh của học sinh, chưa có ảnh thì chữ cái đầu của tên gọi (Nguyễn An: A). */
export default function ChildAvatar({ name, avatarUrl }: { name: string; avatarUrl?: string }) {
  return (
    <span
      aria-hidden="true"
      className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full bg-blue-50 font-bold text-blue-700"
    >
      {avatarUrl ? (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img src={avatarUrl} alt="" className="h-full w-full object-cover" />
      ) : (
        name.trim().split(/\s+/).pop()?.charAt(0).toUpperCase() || "?"
      )}
    </span>
  );
}
