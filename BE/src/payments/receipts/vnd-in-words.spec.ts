import { vndInWords } from './vnd-in-words';

describe('vndInWords', () => {
  it.each([
    [0, 'Không đồng'],
    [5, 'Năm đồng'],
    [10, 'Mười đồng'],
    [15_000, 'Mười lăm nghìn đồng'],
    [21_000, 'Hai mươi mốt nghìn đồng'],
    [24_000, 'Hai mươi tư nghìn đồng'],
    [55_555, 'Năm mươi lăm nghìn năm trăm năm mươi lăm đồng'],
    [105_000, 'Một trăm linh năm nghìn đồng'],
    [110_000, 'Một trăm mười nghìn đồng'],
    [111_000, 'Một trăm mười một nghìn đồng'],
    [1_005_000, 'Một triệu không trăm linh năm nghìn đồng'],
    [1_200_000, 'Một triệu hai trăm nghìn đồng'],
    [1_500_000, 'Một triệu năm trăm nghìn đồng'],
    [1_000_001, 'Một triệu không trăm linh một đồng'],
    [10_050_000, 'Mười triệu không trăm năm mươi nghìn đồng'],
    [1_000_000_000, 'Một tỷ đồng'],
    [2_005_000_300, 'Hai tỷ không trăm linh năm triệu ba trăm đồng'],
    [1_234_000_000_000, 'Một nghìn hai trăm ba mươi tư tỷ đồng'],
  ])('%d', (amount, words) => {
    expect(vndInWords(amount)).toBe(words);
  });
});
