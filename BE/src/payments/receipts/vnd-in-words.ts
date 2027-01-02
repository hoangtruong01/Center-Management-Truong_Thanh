const DIGITS = [
  'không',
  'một',
  'hai',
  'ba',
  'bốn',
  'năm',
  'sáu',
  'bảy',
  'tám',
  'chín',
];
const UNITS = ['', 'nghìn', 'triệu'];
const BILLION = 1_000_000_000;

/** Đọc số 1-999. `full`: đọc cả hàng trăm bằng 0 vì phía trước còn số ("không trăm linh năm"). */
function readGroup(n: number, full: boolean): string[] {
  const hundreds = Math.floor(n / 100);
  const tens = Math.floor((n % 100) / 10);
  const ones = n % 10;
  const words: string[] = [];
  if (hundreds > 0 || full) words.push(DIGITS[hundreds], 'trăm');
  if (tens > 1) words.push(DIGITS[tens], 'mươi');
  else if (tens === 1) words.push('mười');
  else if (ones > 0 && words.length > 0) words.push('linh');

  if (ones === 1 && tens > 1) words.push('mốt');
  else if (ones === 4 && tens > 1) words.push('tư');
  else if (ones === 5 && tens > 0) words.push('lăm');
  else if (ones > 0) words.push(DIGITS[ones]);
  return words;
}

function readNumber(n: number, full: boolean): string[] {
  if (n >= BILLION) {
    const rest = n % BILLION;
    return [
      ...readNumber(Math.floor(n / BILLION), full),
      'tỷ',
      ...(rest > 0 ? readNumber(rest, true) : []),
    ];
  }
  const words: string[] = [];
  for (let i = UNITS.length - 1; i >= 0; i--) {
    const group = Math.floor(n / 1000 ** i) % 1000;
    if (group === 0) continue;
    words.push(...readGroup(group, full || words.length > 0));
    if (UNITS[i]) words.push(UNITS[i]);
  }
  return words;
}

/** Số tiền bằng chữ, vd 1500000 thành "Một triệu năm trăm nghìn đồng". */
export function vndInWords(amount: number): string {
  const n = Math.round(Math.abs(amount));
  const text = [...(n === 0 ? ['không'] : readNumber(n, false)), 'đồng'].join(
    ' ',
  );
  return text[0].toUpperCase() + text.slice(1);
}
