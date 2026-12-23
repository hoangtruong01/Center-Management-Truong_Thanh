import { Types } from 'mongoose';
import { branchIdVariants, sameId } from './branch-id';

describe('branch-id', () => {
  const a = new Types.ObjectId();
  const b = new Types.ObjectId();

  it('sameId: 2 document populate khác nhau thì KHÔNG bằng nhau', () => {
    expect(sameId({ _id: a, name: 'A' }, { _id: b, name: 'B' })).toBe(false);
  });

  it('sameId: cùng mã dù khác dạng (chuỗi / ObjectId / document)', () => {
    expect(sameId(a, a.toHexString())).toBe(true);
    expect(sameId({ _id: a }, a.toHexString())).toBe(true);
    expect(sameId(null, null)).toBe(false);
  });

  it('branchIdVariants: trả cả chuỗi và ObjectId', () => {
    const v = branchIdVariants(a.toHexString());
    expect(v).toHaveLength(2);
    expect(v[0]).toBe(a.toHexString());
    expect(v[1]).toBeInstanceOf(Types.ObjectId);
    expect(branchIdVariants('ALL')).toEqual(['ALL']);
  });
});
