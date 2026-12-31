import { describe, expect, it } from 'vitest';
import { archived, JPEG } from './backup-fixture';
import { openBackupArchive, writeBackupArchive } from './backup-archive';

/** A whole archive in memory. */
async function archive(property: string, files: Record<string, Uint8Array>): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of writeBackupArchive(property, archived(files))) chunks.push(chunk);
  return Buffer.concat(chunks);
}

/** Bytes as an upload delivers them, a few at a time. */
async function* chunked(bytes: Uint8Array, size: number): AsyncGenerator<Uint8Array> {
  for (let at = 0; at < bytes.byteLength; at += size) yield bytes.subarray(at, at + size);
}

async function readAll(bytes: Uint8Array, size = 1000) {
  const { property, photos } = await openBackupArchive(chunked(bytes, size));
  const files: Array<[string, number]> = [];
  for await (const photo of photos) files.push([photo.name, photo.bytes.byteLength]);
  return { property, files };
}

describe('backup archive', () => {
  it('reads back what it wrote, however the bytes arrive', async () => {
    const big = new Uint8Array(70_000).fill(7);
    big.set(JPEG);
    const bytes = await archive('{"version":2}', {
      'photos/journal/0.jpg': big,
      'photos/plantings/0.gif': new Uint8Array(3),
    });
    // Each file's header and its bytes in whole blocks, then two empty blocks.
    expect(bytes.byteLength % 512).toBe(0);
    for (const size of [1, 511, 512, 65_536]) {
      expect(await readAll(bytes, size)).toEqual({
        property: { version: 2 },
        files: [
          ['photos/journal/0.jpg', 70_000],
          ['photos/plantings/0.gif', 3],
        ],
      });
    }
  });

  it('writes the ustar headers tar reads', async () => {
    const bytes = await archive('{}', {});
    expect(new TextDecoder().decode(bytes.subarray(0, 11))).toBe('backup.json');
    expect(new TextDecoder().decode(bytes.subarray(257, 263))).toBe('ustar\0');
    expect(new TextDecoder().decode(bytes.subarray(124, 135))).toBe('00000000002');
  });

  it('refuses an archive cut short, as a stopped download leaves it', async () => {
    const bytes = await archive('{}', { 'photos/journal/0.jpg': JPEG });
    await expect(readAll(bytes.subarray(0, bytes.byteLength - 1024 - 512))).rejects.toThrow(
      'This backup is incomplete',
    );
    await expect(readAll(bytes.subarray(0, 600))).rejects.toThrow('This backup is incomplete');
  });

  it.each([
    ['that is not a tar archive', () => new TextEncoder().encode('{"format":"x"}'.padEnd(600))],
    ['whose header is damaged', async () => corrupt(await archive('{}', {}), 0, 0x41)],
    ['that does not start with backup.json', async () => archive('{}', {}).then(renamed)],
    ['whose backup.json is not JSON', () => archive('{', {})],
    ['with a file a backup does not have', () => archive('{}', { 'notes.txt': new Uint8Array(1) })],
    [
      'with a photo larger than a journal photo may be',
      () => archive('{}', { 'photos/journal/0.jpg': new Uint8Array(5 * 1024 * 1024 + 1) }),
    ],
  ])('refuses a file %s', async (_what, make) => {
    await expect(readAll(await make())).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      message: 'This file is not a Hedgerow backup',
    });
  });

  it('refuses an empty archive', async () => {
    await expect(readAll(new Uint8Array(1024))).rejects.toThrow('not a Hedgerow backup');
  });
});

/** A copy with one byte changed, its checksum left as it was. */
function corrupt(bytes: Uint8Array, at: number, value: number): Uint8Array {
  const copy = Uint8Array.from(bytes);
  copy[at] = value;
  return copy;
}

/** A copy whose first file is named `notes.json`, with a checksum that fits. */
function renamed(bytes: Uint8Array): Uint8Array {
  const copy = Uint8Array.from(bytes);
  copy.set(new TextEncoder().encode('notes.json\0'), 0);
  let sum = 0;
  for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 0x20 : copy[i]!;
  copy.set(new TextEncoder().encode(`${sum.toString(8).padStart(6, '0')}\0 `), 148);
  return copy;
}
