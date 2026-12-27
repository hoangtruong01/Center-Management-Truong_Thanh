/** Bỏ dấu và hoa thường để tìm kiếm: gõ "nguyen an" ra "Nguyễn Ân". */
export const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
