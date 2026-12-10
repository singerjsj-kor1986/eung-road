const MAX_PHOTO_BYTES = 15 * 1024 * 1024;

export const PHOTO_BYTE_LIMIT = MAX_PHOTO_BYTES;

export interface DetectedImage {
  contentType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/heic';
  extension: 'jpg' | 'png' | 'webp' | 'heic';
}

export function detectImage(buffer: Buffer): DetectedImage | null {
  if (buffer.length < 12 || buffer.length > MAX_PHOTO_BYTES) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { contentType: 'image/jpeg', extension: 'jpg' };
  }
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return { contentType: 'image/png', extension: 'png' };
  }
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    return { contentType: 'image/webp', extension: 'webp' };
  }
  const brand = buffer.toString('ascii', 4, 12).toLowerCase();
  if (brand.startsWith('ftyp') && ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'].includes(brand.slice(4))) {
    return { contentType: 'image/heic', extension: 'heic' };
  }
  return null;
}

function readUInt(buffer: Buffer, offset: number, little: boolean, size: 2 | 4): number {
  if (offset < 0 || offset + size > buffer.length) return 0;
  if (size === 2) return little ? buffer.readUInt16LE(offset) : buffer.readUInt16BE(offset);
  return little ? buffer.readUInt32LE(offset) : buffer.readUInt32BE(offset);
}

function asciiDate(buffer: Buffer, entry: number, little: boolean): string | null {
  const type = readUInt(buffer, entry + 2, little, 2);
  const count = readUInt(buffer, entry + 4, little, 4);
  if (type !== 2 || count < 10 || count > 40) return null;
  const valueOffset = count <= 4 ? entry + 8 : readUInt(buffer, entry + 8, little, 4);
  if (valueOffset < 0 || valueOffset + count > buffer.length) return null;
  const text = buffer.toString('ascii', valueOffset, valueOffset + count).replace(/\0/g, '');
  const match = text.match(/^(\d{4}):(\d{2}):(\d{2})/);
  if (!match || match[1] === '0000') return null;
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${match[1]}-${match[2]}-${match[3]}`;
}

function findTag(buffer: Buffer, ifd: number, tag: number, little: boolean): string | null {
  if (ifd <= 0 || ifd + 2 > buffer.length) return null;
  const count = readUInt(buffer, ifd, little, 2);
  for (let index = 0; index < count; index += 1) {
    const entry = ifd + 2 + index * 12;
    if (entry + 12 > buffer.length) return null;
    if (readUInt(buffer, entry, little, 2) === tag) return asciiDate(buffer, entry, little);
  }
  return null;
}

function exifPointer(buffer: Buffer, ifd: number, little: boolean): number {
  if (ifd <= 0 || ifd + 2 > buffer.length) return 0;
  const count = readUInt(buffer, ifd, little, 2);
  for (let index = 0; index < count; index += 1) {
    const entry = ifd + 2 + index * 12;
    if (entry + 12 > buffer.length) return 0;
    if (readUInt(buffer, entry, little, 2) === 0x8769) return readUInt(buffer, entry + 8, little, 4);
  }
  return 0;
}

function readTiffDate(tiff: Buffer): string | null {
  if (tiff.length < 8) return null;
  const order = tiff.toString('ascii', 0, 2);
  if (order !== 'II' && order !== 'MM') return null;
  const little = order === 'II';
  const ifd0 = readUInt(tiff, 4, little, 4);
  const exif = exifPointer(tiff, ifd0, little);
  return findTag(tiff, exif, 0x9003, little) ?? findTag(tiff, exif, 0x9004, little);
}

/** JPEG EXIF의 촬영일을 읽습니다. 없으면 null이며, 업로드일로 대체하지 않습니다. */
export function readCapturedDate(buffer: Buffer): string | null {
  if (!(buffer[0] === 0xff && buffer[1] === 0xd8)) return null;
  let offset = 2;
  while (offset + 4 < buffer.length) {
    if (buffer[offset] !== 0xff) return null;
    const marker = buffer[offset + 1];
    if (marker === 0xda || marker === 0xd9) return null;
    const size = buffer.readUInt16BE(offset + 2);
    if (size < 2) return null;
    if (marker === 0xe1 && buffer.toString('ascii', offset + 4, offset + 10) === 'Exif\0\0') {
      return readTiffDate(buffer.subarray(offset + 10, offset + 2 + size));
    }
    offset += 2 + size;
  }
  return null;
}

export async function buildPreview(original: Buffer): Promise<{ bytes: Buffer; width: number | null; height: number | null } | null> {
  try {
    const sharp = (await import('sharp')).default;
    const oriented = sharp(original, { failOn: 'none', limitInputPixels: 40_000_000 }).rotate();
    const meta = await oriented.metadata();
    const bytes = await sharp(original, { failOn: 'none', limitInputPixels: 40_000_000 })
      .rotate()
      .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 74 })
      .toBuffer();
    if (bytes.length === 0 || bytes.length > MAX_PHOTO_BYTES) return null;
    return { bytes, width: meta.width ?? null, height: meta.height ?? null };
  } catch {
    return null;
  }
}
