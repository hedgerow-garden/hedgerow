/** The longest side of a journal photo, in pixels: sharp on a tablet, small to send. */
export const PHOTO_LONGEST_SIDE = 1600;
const QUALITY = 0.85;

/**
 * A photo from the camera or the files, made ready to send: turned the way it
 * was taken, at most {@link PHOTO_LONGEST_SIDE} pixels on its longest side,
 * as a JPEG. Drawing it anew drops its metadata, the place it was taken
 * included, so that does not leave the device.
 *
 * @throws When the browser cannot read the file as an image.
 */
export async function shrinkPhoto(file: Blob): Promise<Blob> {
  const image = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const scale = Math.min(1, PHOTO_LONGEST_SIDE / Math.max(image.width, image.height));
    const width = Math.max(1, Math.round(image.width * scale));
    const height = Math.max(1, Math.round(image.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This browser cannot prepare photos');
    context.drawImage(image, 0, 0, width, height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('This browser cannot prepare photos'))),
        'image/jpeg',
        QUALITY,
      ),
    );
  } finally {
    image.close();
  }
}
