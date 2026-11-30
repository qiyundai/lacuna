export const pageTextLimit = 500;
export const pagePhotoLimit = 3;
export const photoEdgeLimit = 1200;
export const photoByteLimit = 128 * 1024;
export const photoDescriptionLimit = 160;

export type JournalMark = { type: 'bold' | 'italic' };
export type JournalInline = { type: 'text'; text: string; marks?: JournalMark[] } | { type: 'hardBreak'; marks?: JournalMark[] };
type Paragraph = { type: 'paragraph'; content?: JournalInline[] };
type ListItem = { type: 'listItem'; content: [Paragraph, ...JournalBlock[]] };
export type JournalBlock = Paragraph
  | { type: 'bulletList'; content: ListItem[] }
  | { type: 'orderedList'; attrs?: { start: number; type?: null }; content: ListItem[] }
  | { type: 'journalPhoto'; attrs: { id: string; description: string } };
export type JournalDocument = { type: 'doc'; content: JournalBlock[] };
export type JournalPhoto = { id: string; mime: 'image/webp' | 'image/jpeg'; width: number; height: number; data: string };
export type JournalContent = { version: 1; doc: JournalDocument; photos: JournalPhoto[] };

export function journalBody(doc: JournalDocument): string {
  const lines: string[] = [];
  function collect(blocks: JournalBlock[]) {
    for (const block of blocks) {
      if (block.type === 'paragraph') lines.push((block.content ?? []).map(run => run.type === 'text' ? run.text : '\n').join(''));
      if (block.type === 'bulletList' || block.type === 'orderedList') {
        for (const item of block.content) collect(item.content);
      }
    }
  }
  collect(doc.content);
  return lines.join('\n').trim();
}

function fields(value: unknown, allowed: string[]): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every(key => allowed.includes(key));
}

function wholeNumber(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= max;
}

function validInline(value: unknown): value is JournalInline {
  if (!fields(value, ['type', 'text', 'marks'])) return false;
  if (value.marks !== undefined && (!Array.isArray(value.marks) || value.marks.length > 2
    || !value.marks.every(mark => fields(mark, ['type']) && (mark.type === 'bold' || mark.type === 'italic'))
    || new Set(value.marks.map(mark => mark.type)).size !== value.marks.length)) return false;
  if (value.type === 'hardBreak') return value.text === undefined;
  return value.type === 'text' && typeof value.text === 'string' && value.text.length > 0 && value.text.length <= pageTextLimit;
}

function validPhoto(value: unknown): value is JournalPhoto {
  if (!fields(value, ['id', 'mime', 'width', 'height', 'data']) || typeof value.id !== 'string' || !/^[\da-f]{32}$/.test(value.id)
    || !wholeNumber(value.width, photoEdgeLimit) || !wholeNumber(value.height, photoEdgeLimit) || typeof value.data !== 'string'
    || value.data.length < 16 || value.data.length > 4 * Math.ceil(photoByteLimit / 3) || value.data.length % 4 !== 0
    || !/^[A-Za-z0-9+/]+={0,2}$/.test(value.data)) return false;
  const padding = value.data.endsWith('==') ? 2 : Number(value.data.endsWith('='));
  if (value.data.length * 3 / 4 - padding > photoByteLimit) return false;
  const signature = atob(value.data.slice(0, 16));
  if (value.mime === 'image/jpeg') return signature.startsWith('\xff\xd8\xff');
  return value.mime === 'image/webp' && signature.startsWith('RIFF') && signature.endsWith('WEBP');
}

export function validJournalContent(value: unknown): value is JournalContent {
  if (!fields(value, ['version', 'doc', 'photos']) || value.version !== 1 || !Array.isArray(value.photos)
    || value.photos.length > pagePhotoLimit || !value.photos.every(validPhoto)) return false;
  if (!fields(value.doc, ['type', 'content']) || value.doc.type !== 'doc' || !Array.isArray(value.doc.content) || !value.doc.content.length) return false;

  const unusedPhotos = new Set(value.photos.map(photo => photo.id));
  if (unusedPhotos.size !== value.photos.length) return false;
  let remainingNodes = 1500;
  function validBlock(block: unknown, depth: number): block is JournalBlock {
    if (depth > 16 || --remainingNodes < 0 || !fields(block, ['type', 'attrs', 'content'])) return false;
    if (block.type === 'journalPhoto') {
      return block.content === undefined && fields(block.attrs, ['id', 'description']) && typeof block.attrs.id === 'string'
        && typeof block.attrs.description === 'string' && block.attrs.description.length <= photoDescriptionLimit && unusedPhotos.delete(block.attrs.id);
    }
    if (block.type === 'paragraph') {
      if (block.attrs !== undefined) return false;
      if (block.content === undefined) return true;
      if (!Array.isArray(block.content)) return false;
      remainingNodes -= block.content.length;
      return remainingNodes >= 0 && block.content.every(validInline);
    }
    if (block.type !== 'bulletList' && block.type !== 'orderedList') return false;
    if (block.attrs !== undefined && (block.type !== 'orderedList' || !fields(block.attrs, ['start', 'type'])
      || !wholeNumber(block.attrs.start, Number.MAX_SAFE_INTEGER) || (block.attrs.type != null))) return false;
    return Array.isArray(block.content) && block.content.length > 0 && block.content.every(item =>
      fields(item, ['type', 'content']) && item.type === 'listItem' && Array.isArray(item.content)
      && item.content[0]?.type === 'paragraph' && item.content.every(child => validBlock(child, depth + 1)));
  }

  if (!value.doc.content.every(block => validBlock(block, 0)) || unusedPhotos.size) return false;
  const body = journalBody(value.doc as JournalDocument);
  return body.length <= pageTextLimit && (!!body || value.photos.length > 0);
}
