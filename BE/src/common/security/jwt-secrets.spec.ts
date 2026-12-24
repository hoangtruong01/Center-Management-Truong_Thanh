import { checkJwtSecrets, JWT_SECRET_MIN_LENGTH } from './jwt-secrets';

const LONG_A = 'a'.repeat(JWT_SECRET_MIN_LENGTH);
const LONG_B = 'b'.repeat(JWT_SECRET_MIN_LENGTH);

describe('checkJwtSecrets', () => {
  const run = (env: Record<string, string | undefined>) => {
    const warnings: string[] = [];
    checkJwtSecrets(env, (m) => warnings.push(m));
    return warnings;
  };

  it('không phải production: bỏ qua cả giá trị mẫu', () => {
    expect(run({ NODE_ENV: 'development', JWT_SECRET: 'change-me', REFRESH_JWT_SECRET: 'change-me' })).toEqual([]);
    expect(run({ JWT_SECRET: 'x', REFRESH_JWT_SECRET: 'x' })).toEqual([]);
  });

  it.each([
    ['JWT_SECRET', { JWT_SECRET: 'change-me', REFRESH_JWT_SECRET: LONG_B }],
    ['REFRESH_JWT_SECRET', { JWT_SECRET: LONG_A, REFRESH_JWT_SECRET: 'Change-Me-refresh-0123456789abcdef' }],
  ])('production + %s là giá trị mẫu => throw', (name, env) => {
    expect(() => run({ NODE_ENV: 'production', ...env })).toThrow(name);
  });

  it('production + access trùng refresh => throw', () => {
    expect(() =>
      run({ NODE_ENV: 'production', JWT_SECRET: LONG_A, REFRESH_JWT_SECRET: LONG_A }),
    ).toThrow('phải khác nhau');
  });

  it('production + khoá ngắn => chỉ cảnh báo, không throw, không lộ giá trị', () => {
    const secret = 'ngan-qua-123';
    const warnings = run({ NODE_ENV: 'production', JWT_SECRET: secret, REFRESH_JWT_SECRET: LONG_B });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('JWT_SECRET');
    expect(warnings.join(' ')).not.toContain(secret);
  });

  it('production + khoá dài, khác nhau => không cảnh báo', () => {
    expect(run({ NODE_ENV: 'production', JWT_SECRET: LONG_A, REFRESH_JWT_SECRET: LONG_B })).toEqual([]);
  });

  it('thông báo lỗi không chứa giá trị khoá', () => {
    try {
      run({ NODE_ENV: 'production', JWT_SECRET: LONG_A, REFRESH_JWT_SECRET: LONG_A });
    } catch (e) {
      expect((e as Error).message).not.toContain(LONG_A);
    }
  });
});
