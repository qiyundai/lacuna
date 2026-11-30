import type { ArchiveData, EntryData } from './api.js';
import type { JournalBlock, JournalInline } from './journal-content.js';

export function dateLabel(unix: number, options: Intl.DateTimeFormatOptions = { month: 'long', day: 'numeric', year: 'numeric' }) {
  return new Date(unix * 1000).toLocaleDateString(undefined, options);
}
export function groupThoughts(entries: EntryData[]) {
  const groups: { key: string; label: string; entries: EntryData[] }[] = [];
  for (const entry of entries) {
    const date = new Date(entry.created_at * 1000);
    const key = `${date.getFullYear()}-${date.getMonth()}`;
    let group = groups.at(-1);
    if (group?.key !== key) { group = { key, label: dateLabel(entry.created_at, { month: 'long', year: 'numeric' }), entries: [] }; groups.push(group); }
    group.entries.push(entry);
  }
  return groups;
}
function escapeMarkdown(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replace(/[\\`*_[\]{}#!+.~|-]/g, '\\$&');
}

function markdownRun(run: JournalInline): string {
  if (run.type === 'hardBreak') return '  \n';
  const text = escapeMarkdown(run.text);
  return (run.marks ?? []).reduceRight((value, mark) => mark.type === 'bold' ? `<strong>${value}</strong>` : `<em>${value}</em>`, text);
}

function markdownBlocks(blocks: JournalBlock[]): string {
  return blocks.map(block => {
    if (block.type === 'paragraph') return (block.content ?? []).map(markdownRun).join('');
    if (block.type === 'journalPhoto') {
      const description = block.attrs.description.trim();
      return description ? `[Photo — ${escapeMarkdown(description)}]` : '[Photo]';
    }
    return block.content.map((item, index) => {
      const marker = block.type === 'orderedList' ? `${(block.attrs?.start ?? 1) + index}. ` : '- ';
      const lines = markdownBlocks(item.content).split('\n');
      return marker + lines.map((line, index) => index && line ? ' '.repeat(marker.length) + line : line).join('\n');
    }).join('\n');
  }).filter(Boolean).join('\n\n');
}

export function archiveMarkdown(archive: ArchiveData) {
  const lines = ['# Lacuna', '', `Exported ${archive.exported_at}`, '', '## Your words', ''];
  for (const entry of archive.entries) {
    const page = entry.richContent ? markdownBlocks(entry.richContent.doc.content) : entry.body;
    lines.push(`### ${dateLabel(entry.created_at)}${entry.kept_at ? ' · Kept close' : ''}`, '', page, '');
  }
  if (archive.memoirs.length) lines.push('## Living memoir editions', '', 'Generated reflections, shaped from your entries.', '');
  for (const edition of archive.memoirs) lines.push(`### ${dateLabel(edition.generated_at)}`, '', edition.prose, '');
  for(const chapter of archive.book?.chapters??[]){
    const passages=chapter.passages.filter(p=>p.prose);
    if(!passages.length)continue;
    const first=archive.entries.find(e=>e.id===passages[0]!.pages[0]);
    lines.push('## '+(passages[0]!.title || (first?dateLabel(first.created_at):'Living memoir')),'');
    for(const passage of passages)lines.push(passage.prose,'');
  }
  return lines.join('\n');
}
export function downloadFile(text: string, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a'); link.href = url; link.download = filename;
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
