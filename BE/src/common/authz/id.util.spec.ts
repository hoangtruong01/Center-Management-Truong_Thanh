import { Types } from 'mongoose';
import {
  idIn,
  idVariants,
  sameId,
  toIdSet,
  toIdString,
} from './id.util';

describe('id.util', () => {
  const hex = '64b7f0c2a1b2c3d4e5f60718';
  const oid = new Types.ObjectId(hex);

  it('chuẩn hoá chuỗi hex hoa/thường và ObjectId về cùng một giá trị', () => {
    expect(toIdString(hex.toUpperCase())).toBe(hex);
    expect(toIdString(oid)).toBe(hex);
    expect(toIdString(` ${hex} `)).toBe(hex);
  });

  it('đọc được document đã populate và lean', () => {
    expect(toIdString({ _id: oid, name: 'A' })).toBe(hex);
    expect(toIdString({ _id: hex })).toBe(hex);
    expect(toIdString({ _id: { _id: oid } })).toBe(hex);
  });

  it('không bao giờ coi hai object lạ là bằng nhau (lỗi "[object Object]")', () => {
    expect(toIdString({ name: 'A' })).toBeNull();
    expect(sameId({ name: 'A' }, { name: 'B' })).toBe(false);
    expect(sameId({}, {})).toBe(false);
  });

  it('null/undefined/rỗng không khớp với gì, kể cả với nhau', () => {
    expect(sameId(null, null)).toBe(false);
    expect(sameId(undefined, undefined)).toBe(false);
    expect(sameId('', '')).toBe(false);
    expect(toIdString('   ')).toBeNull();
  });

  it('sameId khớp giữa chuỗi và ObjectId', () => {
    expect(sameId(hex, oid)).toBe(true);
    expect(sameId(oid, { _id: hex.toUpperCase() })).toBe(true);
    expect(sameId(hex, new Types.ObjectId())).toBe(false);
  });

  it('không đệ quy vô hạn với getter _id của ObjectId', () => {
    expect(oid._id).toBe(oid);
    expect(toIdString(oid)).toBe(hex);
  });

  it('idIn / toIdSet bỏ phần tử không hợp lệ', () => {
    expect(idIn([oid, null, { x: 1 }], hex)).toBe(true);
    expect(idIn([hex], null)).toBe(false);
    expect(idIn(null, hex)).toBe(false);
    expect([...toIdSet([hex, oid, null, {}, 'legacy'])].sort()).toEqual(
      [hex, 'legacy'].sort(),
    );
  });

  it('idVariants trả cả chuỗi lẫn ObjectId cho id hợp lệ, rỗng cho id sai', () => {
    const v = idVariants(oid);
    expect(v).toHaveLength(2);
    expect(v[0]).toBe(hex);
    expect(v[1]).toBeInstanceOf(Types.ObjectId);
    expect(idVariants('not-an-object-id')).toEqual(['not-an-object-id']);
    expect(idVariants(null)).toEqual([]);
    expect(idVariants({})).toEqual([]);
  });
});
