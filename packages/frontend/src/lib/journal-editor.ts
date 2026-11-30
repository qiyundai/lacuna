import { Node } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { Fragment } from '@tiptap/pm/model';
import { Selection, TextSelection, type EditorState } from '@tiptap/pm/state';
import StarterKit from '@tiptap/starter-kit';
import type { JournalPhoto } from './journal-content.js';
import { journalPhotoUrl } from './journal-photo.js';

const prose = StarterKit.configure({
  blockquote: false, code: false, codeBlock: false, heading: false, horizontalRule: false,
  link: false, strike: false, underline: false, trailingNode: false,
});

export function journalExtensions(photos: ReadonlyMap<string, JournalPhoto>) {
  const photo = Node.create({
    name: 'journalPhoto',
    group: 'block',
    atom: true,
    selectable: true,
    addAttributes() {
      return { id: { default: null }, description: { default: '' } };
    },
    renderHTML() {
      return ['figure', {}, 'Photo'];
    },
    addNodeView() {
      return ({ node }) => {
        const dom = document.createElement('figure');
        dom.className = 'journal-photo';
        dom.contentEditable = 'false';
        const image = document.createElement('img');
        image.alt = node.attrs.description.trim() || 'Journal photo';
        image.draggable = false;
        const photo = photos.get(node.attrs.id);
        const url = photo && journalPhotoUrl(photo);
        if (photo && url) {
          image.width = photo.width;
          image.height = photo.height;
          image.src = url;
        }
        dom.append(image);
        return {
          dom,
          update(next) {
            if (next.type !== node.type || next.attrs.id !== node.attrs.id) return false;
            image.alt = next.attrs.description.trim() || 'Journal photo';
            return true;
          },
          destroy() { if (url) URL.revokeObjectURL(url); },
        };
      };
    },
  });
  return [prose, photo];
}

export function insertJournalPhoto(state: EditorState, position: number, id: string) {
  const { paragraph, journalPhoto, listItem } = state.schema.nodes;
  const point = state.doc.resolve(position);
  const photo = journalPhoto!.create({ id });
  const change = state.tr;
  let caret: number;
  if (point.parent.type === paragraph) {
    const needsFirstParagraph = point.node(point.depth - 1).type === listItem && point.index(point.depth - 1) === 0;
    if (point.parentOffset || needsFirstParagraph) {
      change.split(position).insert(position + 1, photo);
      caret = position + photo.nodeSize + 2;
    } else {
      change.insert(point.before(), photo);
      caret = position + photo.nodeSize;
    }
  } else {
    const content = Fragment.fromArray([photo, paragraph!.create()]);
    const index = point.index();
    const insertAt = point.parent.canReplace(index, index, content) ? position : state.doc.content.size;
    change.insert(insertAt, content);
    caret = insertAt + photo.nodeSize + 1;
  }
  if (state.selection.to === position) change.setSelection(TextSelection.create(change.doc, caret)).scrollIntoView();
  return closeHistory(change);
}

export function removeSelectedPhoto(state: EditorState) {
  const change = state.tr.deleteSelection();
  return closeHistory(change.setSelection(Selection.near(change.selection.$from)).scrollIntoView());
}
