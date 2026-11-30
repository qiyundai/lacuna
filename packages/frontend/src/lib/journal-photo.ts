import { photoByteLimit, photoEdgeLimit, type JournalPhoto } from './journal-content.js';
import { base64, bytes } from './web-vault.js';

export const photoFileTypes = 'image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif';
const photoFileLimit = 24 * 1024 * 1024;
const photoPixelLimit = 50_000_000;

function sourceMime(header: Uint8Array): string | undefined {
  const magic = String.fromCharCode(...header);
  if (magic.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (magic.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (magic.startsWith('RIFF') && magic.slice(8, 12) === 'WEBP') return 'image/webp';
  if (magic.slice(4, 8) === 'ftyp' && /^(heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/.test(magic.slice(8, 12))) return 'image/heic';
}

function encode(canvas: HTMLCanvasElement, mime: JournalPhoto['mime'], quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not prepare this photo.')), mime, quality);
  });
}

export async function prepareJournalPhoto(file: File, signal: AbortSignal): Promise<JournalPhoto> {
  if (file.size > photoFileLimit) throw new Error('Choose a photo under 24 MB.');
  const mime = sourceMime(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
  if (!mime) throw new Error('Choose a JPEG, PNG, WebP, or HEIC photo.');
  signal.throwIfAborted();

  const source = URL.createObjectURL(file.slice(0, file.size, mime));
  const image = new Image();
  const cancel = () => image.removeAttribute('src');
  const canvas = document.createElement('canvas');
  try {
    signal.addEventListener('abort', cancel, { once: true });
    image.src = source;
    try { await image.decode(); }
    catch { throw new Error('This browser could not open the photo. Try a JPEG or PNG.'); }
    signal.throwIfAborted();

    const { naturalWidth, naturalHeight } = image;
    if (!naturalWidth || !naturalHeight || naturalWidth * naturalHeight > photoPixelLimit) throw new Error('Choose a smaller photo.');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This browser could not prepare the photo.');
    let outputMime: JournalPhoto['mime'] = 'image/webp';
    const longestEdge = Math.max(naturalWidth, naturalHeight);
    for (const edge of [photoEdgeLimit, 960, 720, 480]) {
      const scale = Math.min(1, edge / longestEdge);
      canvas.width = Math.max(1, Math.round(naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(naturalHeight * scale));
      if (outputMime === 'image/jpeg') {
        context.fillStyle = '#fff';
        context.fillRect(0, 0, canvas.width, canvas.height);
      }
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.82, 0.69, 0.55]) {
        signal.throwIfAborted();
        let blob = await encode(canvas, outputMime, quality);
        if (blob.type !== outputMime && outputMime === 'image/webp') {
          outputMime = 'image/jpeg';
          context.globalCompositeOperation = 'destination-over';
          context.fillStyle = '#fff';
          context.fillRect(0, 0, canvas.width, canvas.height);
          blob = await encode(canvas, outputMime, quality);
        }
        if (blob.type === outputMime && blob.size <= photoByteLimit) {
          const data = base64(new Uint8Array(await blob.arrayBuffer()));
          signal.throwIfAborted();
          return { id: crypto.randomUUID().replaceAll('-', ''), mime: outputMime, width: canvas.width, height: canvas.height, data };
        }
      }
    }
    throw new Error('This photo is too large for a journal page. Try a smaller one.');
  } finally {
    signal.removeEventListener('abort', cancel);
    cancel();
    URL.revokeObjectURL(source);
    canvas.width = canvas.height = 0;
  }
}

export function journalPhotoUrl(photo: JournalPhoto): string {
  return URL.createObjectURL(new Blob([bytes(photo.data)], { type: photo.mime }));
}
