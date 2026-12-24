import { isAllowedAvatarUrl } from './avatar-url';

describe('isAllowedAvatarUrl', () => {
  const ORIGINAL = process.env.CLOUDINARY_CLOUD_NAME;
  afterEach(() => {
    if (ORIGINAL === undefined) delete process.env.CLOUDINARY_CLOUD_NAME;
    else process.env.CLOUDINARY_CLOUD_NAME = ORIGINAL;
  });

  const ok =
    'https://res.cloudinary.com/trungtam/image/upload/v1/avatars/a.jpg';

  it('chưa đặt env: nhận mọi cloud trên res.cloudinary.com/<cloud>/image/upload/', () => {
    delete process.env.CLOUDINARY_CLOUD_NAME;
    expect(isAllowedAvatarUrl(ok)).toBe(true);
    expect(
      isAllowedAvatarUrl('https://res.cloudinary.com/khac/image/upload/x.png'),
    ).toBe(true);
  });

  it('đã đặt env: chỉ nhận đúng cloud đó', () => {
    process.env.CLOUDINARY_CLOUD_NAME = 'trungtam';
    expect(isAllowedAvatarUrl(ok)).toBe(true);
    expect(
      isAllowedAvatarUrl('https://res.cloudinary.com/khac/image/upload/x.png'),
    ).toBe(false);
  });

  it('env sai định dạng => coi như chưa đặt', () => {
    process.env.CLOUDINARY_CLOUD_NAME = 'a/b';
    expect(isAllowedAvatarUrl(ok)).toBe(true);
  });

  it.each([
    ['http', 'http://res.cloudinary.com/trungtam/image/upload/a.jpg'],
    ['domain khác', 'https://evil.example/trungtam/image/upload/a.jpg'],
    [
      'subdomain giả',
      'https://res.cloudinary.com.evil.example/t/image/upload/a.jpg',
    ],
    [
      'có user@',
      'https://res.cloudinary.com@evil.example/t/image/upload/a.jpg',
    ],
    ['có port', 'https://res.cloudinary.com:8443/t/image/upload/a.jpg'],
    ['video', 'https://res.cloudinary.com/trungtam/video/upload/a.mp4'],
    ['raw', 'https://res.cloudinary.com/trungtam/raw/upload/a.html'],
    ['không có action', 'https://res.cloudinary.com/trungtam/image/a.jpg'],
    ['data URI', 'data:image/png;base64,iVBORw0KGgo='],
    ['javascript', 'javascript:alert(1)'],
    ['không phải URL', 'không phải url'],
    ['quá dài', `https://res.cloudinary.com/t/image/upload/${'a'.repeat(500)}`],
    ['không phải chuỗi', 123],
  ])('từ chối: %s', (_label, value) => {
    delete process.env.CLOUDINARY_CLOUD_NAME;
    expect(isAllowedAvatarUrl(value)).toBe(false);
  });
});
