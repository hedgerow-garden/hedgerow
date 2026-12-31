import {
  BACKUP_ARCHIVE_PROPERTY,
  domainError,
  JOURNAL_PHOTO_MAX_BYTES,
  PLANTING_PHOTO_MAX_BYTES,
} from '@hedgerow/shared-types';

/** One file of a backup archive: its name there, and its bytes. */
export interface ArchiveFile {
  name: string;
  bytes: Uint8Array;
}

const BLOCK = 512;
/** The most a `backup.json` may hold: as much as a whole version 1 file could. */
const PROPERTY_MAX_BYTES = 200_000_000;

/** The largest file the archive may hold under this name; 0 for a name it may not have. */
function maxBytes(name: string): number {
  if (name === BACKUP_ARCHIVE_PROPERTY) return PROPERTY_MAX_BYTES;
  if (name.startsWith('photos/journal/')) return JOURNAL_PHOTO_MAX_BYTES;
  if (name.startsWith('photos/plantings/')) return PLANTING_PHOTO_MAX_BYTES;
  return 0;
}

const notBackup = () => domainError('VALIDATION_ERROR', 'This file is not a Hedgerow backup');

/** A tar header block (POSIX ustar) for a plain file. */
function header(name: string, size: number, mtime: Date): Uint8Array {
  const block = new Uint8Array(BLOCK);
  const put = (at: number, text: string) => block.set(new TextEncoder().encode(text), at);
  const octal = (value: number, width: number) => `${value.toString(8).padStart(width - 1, '0')}\0`;
  put(0, name);
  put(100, octal(0o644, 8));
  put(108, octal(0, 8));
  put(116, octal(0, 8));
  put(124, octal(size, 12));
  put(136, octal(Math.floor(mtime.getTime() / 1000), 12));
  put(148, '        ');
  put(156, '0');
  put(257, 'ustar\u000000');
  put(148, octal(checksum(block), 7) + ' ');
  return block;
}

/** The sum of a header's bytes, its checksum field read as spaces. */
function checksum(block: Uint8Array): number {
  let sum = 0;
  for (const [i, byte] of block.entries()) sum += i >= 148 && i < 156 ? 0x20 : byte;
  return sum;
}

const padding = (size: number) => new Uint8Array((BLOCK - (size % BLOCK)) % BLOCK);

/**
 * A backup archive as a tar stream: `backup.json` first, then each photo as
 * it comes, so no more than one photo is held at once. Every entry says its
 * size up front, which lets a restore read it as a stream too.
 *
 * @see ADR 0056
 */
export async function* writeBackupArchive(
  property: string,
  photos: AsyncIterable<ArchiveFile>,
  now = new Date(),
): AsyncGenerator<Uint8Array> {
  const json = new TextEncoder().encode(property);
  yield header(BACKUP_ARCHIVE_PROPERTY, json.byteLength, now);
  yield json;
  yield padding(json.byteLength);
  for await (const photo of photos) {
    yield header(photo.name, photo.bytes.byteLength, now);
    yield photo.bytes;
    yield padding(photo.bytes.byteLength);
  }
  // The end of an archive: two empty blocks.
  yield new Uint8Array(BLOCK * 2);
}

/** Reads exact byte counts from a stream of chunks. */
class ByteReader {
  private chunks: Uint8Array[] = [];
  private held = 0;
  private readonly source: AsyncIterator<Uint8Array>;

  constructor(body: AsyncIterable<Uint8Array>) {
    this.source = body[Symbol.asyncIterator]();
  }

  /** The next `n` bytes; `null` when the stream ends first. */
  async take(n: number): Promise<Uint8Array | null> {
    while (this.held < n) {
      const next = await this.source.next();
      if (next.done) return null;
      this.chunks.push(next.value);
      this.held += next.value.byteLength;
    }
    const [only, ...more] = this.chunks;
    const all = only && more.length === 0 ? only : concat(this.chunks, this.held);
    this.chunks = all.byteLength > n ? [all.subarray(n)] : [];
    this.held -= n;
    return all.subarray(0, n);
  }
}

function concat(chunks: Uint8Array[], total: number): Uint8Array {
  const all = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.byteLength;
  }
  return all;
}

/** A header's text field, up to its first NUL. */
function field(block: Uint8Array, at: number, width: number): string {
  const bytes = block.subarray(at, at + width);
  const end = bytes.indexOf(0);
  return new TextDecoder().decode(end === -1 ? bytes : bytes.subarray(0, end));
}

/**
 * The files of a backup archive, read as a stream, each whole before the
 * next. Only plain files under the names a backup has are taken, each within
 * its size, which the header says before any of it is read.
 *
 * @throws `VALIDATION_ERROR` for a file that is not a backup archive, and for
 *   one that ends early (a download or an upload cut short).
 */
export async function* readBackupArchive(
  body: AsyncIterable<Uint8Array>,
): AsyncGenerator<ArchiveFile> {
  const reader = new ByteReader(body);
  for (;;) {
    const block = await reader.take(BLOCK);
    if (!block) throw incomplete();
    if (block.every((b) => b === 0)) return;
    if (
      field(block, 257, 5) !== 'ustar' ||
      Number.parseInt(field(block, 148, 8), 8) !== checksum(block)
    ) {
      throw notBackup();
    }
    const type = field(block, 156, 1);
    const prefix = field(block, 345, 155);
    const name = prefix ? `${prefix}/${field(block, 0, 100)}` : field(block, 0, 100);
    const size = Number.parseInt(field(block, 124, 12).trim(), 8);
    // NaN, from a size that is not octal, fails `size >= 0` too.
    const sizeFits = size >= 0 && size <= maxBytes(name);
    if ((type !== '0' && type !== '') || !sizeFits) throw notBackup();
    const bytes = await reader.take(size);
    if (!bytes || !(await reader.take(padding(size).byteLength))) throw incomplete();
    yield { name, bytes };
  }
}

const incomplete = () =>
  domainError(
    'VALIDATION_ERROR',
    'This backup is incomplete: it ends early. Download the backup again',
  );

/**
 * A backup archive's `backup.json`, parsed, and the photos after it, still to
 * be read.
 *
 * @throws `VALIDATION_ERROR` when it does not start with `backup.json`.
 */
export async function openBackupArchive(
  body: AsyncIterable<Uint8Array>,
): Promise<{ property: unknown; photos: AsyncIterable<ArchiveFile> }> {
  const files = readBackupArchive(body);
  const first = await files.next();
  if (first.done || first.value.name !== BACKUP_ARCHIVE_PROPERTY) throw notBackup();
  let property: unknown;
  try {
    property = JSON.parse(new TextDecoder().decode(first.value.bytes));
  } catch {
    throw notBackup();
  }
  return { property, photos: { [Symbol.asyncIterator]: () => files } };
}
