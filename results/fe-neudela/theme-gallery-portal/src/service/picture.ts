// Pictures are made smaller in the browser, before they are sent: a photo of a phone has ten times the size
// anyone needs to look at it, and this often goes over a mobile connection.

/** Pixels of the longest side of a picture that is sent. */
const LONGEST_SIDE = 1600;
const QUALITY = 0.85;

/** The file cannot be read as a picture. */
export class UnreadablePicture extends Error {}

/**
 * A picture as it is sent: at most 1600 pixels wide and high, the right way up, and a JPEG unless only another kind
 * is accepted. Any other file stays as it is.
 */
export async function shrinkPicture(file: Blob, accept: string[] = ['image/jpeg']): Promise<Blob> {
  if (!file.type.startsWith('image/')) return file;
  let picture: ImageBitmap;
  try {
    picture = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new UnreadablePicture();
  }
  const scale = Math.min(1, LONGEST_SIDE / Math.max(picture.width, picture.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(picture.width * scale));
  canvas.height = Math.max(1, Math.round(picture.height * scale));
  const paper = canvas.getContext('2d')!;
  const type = accept.includes('image/jpeg') ? 'image/jpeg' : 'image/png';
  if (type === 'image/jpeg') { // it has no transparency: what shows through would be black
    paper.fillStyle = '#fff';
    paper.fillRect(0, 0, canvas.width, canvas.height);
  }
  paper.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new UnreadablePicture())), type, QUALITY);
  });
}
