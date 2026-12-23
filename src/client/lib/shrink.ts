const LONGEST = 2000;

/** A photo of a page is just as readable at 2,000 pixels, and uploads many times faster. Kept as it is when the browser cannot open it. `always` turns even a small one into a JPEG. */
export async function shrink(file: File, always = false): Promise<File> {
  if (!always && (!file.type.startsWith('image/') || file.size < 600_000)) return file;
  try {
    const picture = await createImageBitmap(file);
    const scale = Math.min(1, LONGEST / Math.max(picture.width, picture.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(picture.width * scale);
    canvas.height = Math.round(picture.height * scale);
    const paint = canvas.getContext('2d')!;
    // A JPEG has no see-through parts: without this they turn black, and dark writing on them disappears.
    paint.fillStyle = '#fff';
    paint.fillRect(0, 0, canvas.width, canvas.height);
    paint.drawImage(picture, 0, 0, canvas.width, canvas.height);
    picture.close();
    const small = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.85));
    return small && (always || small.size < file.size) ? new File([small], file.name.replace(/\.\w+$/, '.jpg'), { type: 'image/jpeg' }) : file;
  } catch {
    return file;
  }
}
