import { openBackupArchive, writeBackupArchive } from '@hedgerow/gardens-data';
import type { PropertyBackupDto } from '@hedgerow/shared-types';

async function* once(bytes: Uint8Array): AsyncGenerator<Uint8Array> {
  yield bytes;
}

/** A downloaded backup archive's `backup.json` and photos, by file name. */
export async function readArchive(
  bytes: Uint8Array,
): Promise<{ backup: PropertyBackupDto; files: Map<string, Uint8Array> }> {
  const { property, photos } = await openBackupArchive(once(bytes));
  const files = new Map<string, Uint8Array>();
  for await (const photo of photos) files.set(photo.name, photo.bytes);
  return { backup: property as PropertyBackupDto, files };
}

/** A backup archive as a file to upload, made the way the API makes one. */
export async function archiveFile(
  backup: unknown,
  files: ReadonlyMap<string, Uint8Array>,
): Promise<Blob> {
  async function* photos() {
    for (const [name, bytes] of files) yield { name, bytes };
  }
  const chunks: Uint8Array[] = [];
  for await (const chunk of writeBackupArchive(JSON.stringify(backup), photos())) {
    chunks.push(chunk);
  }
  const all = new Uint8Array(chunks.reduce((n, chunk) => n + chunk.byteLength, 0));
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.byteLength;
  }
  return new Blob([all], { type: 'application/x-tar' });
}
