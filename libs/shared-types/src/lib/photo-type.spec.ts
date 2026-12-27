import { describe, expect, it } from 'vitest';
import { photoType } from './photo-type';

const bytes = (...values: Array<number | string>) =>
  new Uint8Array(
    values.flatMap((v) => (typeof v === 'string' ? [...new TextEncoder().encode(v)] : [v])),
  );

describe('photoType', () => {
  it('knows JPEG, PNG, and WebP by their first bytes', () => {
    expect(photoType(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('image/jpeg');
    expect(photoType(bytes(0x89, 'PNG', 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe('image/png');
    expect(photoType(bytes('RIFF', 0, 0, 0, 0, 'WEBPVP8 '))).toBe('image/webp');
  });

  it('is null for anything else, whatever it claims to be', () => {
    expect(photoType(bytes('<svg xmlns="http://www.w3.org/2000/svg">'))).toBeNull();
    expect(photoType(bytes('GIF89a'))).toBeNull();
    expect(photoType(bytes('RIFF', 0, 0, 0, 0, 'WAVE'))).toBeNull();
    expect(photoType(new Uint8Array())).toBeNull();
  });
});
