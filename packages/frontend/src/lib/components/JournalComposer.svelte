<script lang="ts">
  import { Editor } from '@tiptap/core';
  import { NodeSelection } from '@tiptap/pm/state';
  import type { EditorView } from '@tiptap/pm/view';
  import { onMount } from 'svelte';
  import Icon from './Icon.svelte';
  import { insertJournalPhoto, journalExtensions, removeSelectedPhoto } from '$lib/journal-editor.js';
  import { journalBody, pagePhotoLimit, pageTextLimit, photoDescriptionLimit, type JournalContent, type JournalDocument, type JournalPhoto } from '$lib/journal-content.js';
  import { photoFileTypes, prepareJournalPhoto } from '$lib/journal-photo.js';
  import { journalSpellingEnabled, journalSpellingKey } from '$lib/journal-spelling.js';

  let { draft, busy, disabled, saveError, onDraftChange, onSave }: {
    draft?: JournalContent;
    busy: boolean;
    disabled: boolean;
    saveError: string;
    onDraftChange: (content: JournalContent) => void;
    onSave: () => void;
  } = $props();

  const formatButtons = [
    { type: 'bold', label: 'Bold', icon: 'bold', shortcut: 'Control+B Meta+B' },
    { type: 'italic', label: 'Italic', icon: 'italic', shortcut: 'Control+I Meta+I' },
    { type: 'bulletList', label: 'Bulleted list', icon: 'bullet-list' },
    { type: 'orderedList', label: 'Numbered list', icon: 'numbered-list' },
  ] as const;

  let host: HTMLDivElement;
  let picker: HTMLInputElement;
  let photoButton: HTMLButtonElement;
  let editor = $state.raw<Editor>();
  let spellcheck = $state(journalSpellingEnabled());
  let preparing = $state(false);
  let photoError = $state('');
  let selectedPhoto = $state<{ description: string }>();
  let formats = $state<string[]>([]);
  let insertionPoint: number | undefined;
  const lifetime = new AbortController();
  const photos = new Map<string, JournalPhoto>();
  const textLength = $derived(draft ? journalBody(draft.doc).length : 0);
  const photoCount = $derived(draft?.photos.length ?? 0);
  const canSave = $derived(!disabled && !busy && !preparing && !!(textLength || photoCount) && textLength <= pageTextLimit);
  const canAddPhoto = $derived(!disabled && !busy && !preparing && photoCount < pagePhotoLimit);

  function editorAttributes() {
    return {
      id: 'journal-prose-editor', class: 'journal-prose', role: 'textbox', 'aria-multiline': 'true',
      'aria-label': 'Your journal entry', spellcheck: String(spellcheck), autocorrect: spellcheck ? 'on' : 'off',
      writingsuggestions: 'false',
    };
  }

  onMount(() => {
    for (const photo of draft?.photos ?? []) photos.set(photo.id, photo);
    const instance = new Editor({
      element: host,
      extensions: journalExtensions(photos),
      enableInputRules: false,
      enablePasteRules: false,
      content: draft?.doc,
      editorProps: {
        attributes: editorAttributes(),
        handleKeyDown(view, event) {
          if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey) || event.isComposing || view.composing) return false;
          event.preventDefault();
          submit();
          return true;
        },
        handleDOMEvents: { paste: pasteContent, drop: dropPhoto },
        transformPastedHTML: () => '',
        dragCopies: () => false,
      },
      onTransaction({ editor, transaction }) {
        if (insertionPoint !== undefined) insertionPoint = transaction.mapping.map(insertionPoint, -1);
        formats = formatButtons.filter(button => editor.isActive(button.type)).map(button => button.type);
        const selection = editor.state.selection;
        selectedPhoto = selection instanceof NodeSelection && selection.node.type.name === 'journalPhoto'
          ? { description: selection.node.attrs.description }
          : undefined;
      },
      onUpdate({ editor }) {
        const attached: JournalPhoto[] = [];
        editor.state.doc.descendants(node => {
          if (node.type.name === 'journalPhoto') {
            const photo = photos.get(node.attrs.id);
            if (photo) attached.push(photo);
          }
        });
        onDraftChange({ version: 1, doc: editor.getJSON() as JournalDocument, photos: attached });
      },
    });
    editor = instance;
    const updateSpelling = (event: StorageEvent) => {
      if (event.key === journalSpellingKey || event.key === null) spellcheck = journalSpellingEnabled();
    };
    window.addEventListener('storage', updateSpelling, { signal: lifetime.signal });
    return () => {
      lifetime.abort();
      instance.destroy();
    };
  });

  $effect(() => {
    editor?.setOptions({ editorProps: { ...editor.options.editorProps, attributes: editorAttributes() } });
  });
  $effect(() => { editor?.setEditable(!busy && !disabled, false); });

  function submit() {
    if (canSave && !editor?.view.composing) onSave();
  }

  function format(type: typeof formatButtons[number]['type'], event: MouseEvent) {
    if (!editor || disabled || busy || editor.view.composing) return;
    const commands = { bold: 'toggleBold', italic: 'toggleItalic', bulletList: 'toggleBulletList', orderedList: 'toggleOrderedList' } as const;
    editor.commands[commands[type]]();
    if (event.detail) editor.view.focus();
  }

  function toolbarFallback(toolbar: HTMLElement) {
    if ('focusGroup' in HTMLElement.prototype) return;
    const buttons = Array.from(toolbar.querySelectorAll('button'));
    const events = new AbortController();
    function tabStop(button: HTMLButtonElement) {
      for (const item of buttons) item.tabIndex = item === button ? 0 : -1;
    }
    tabStop(buttons[0]!);
    toolbar.addEventListener('focusin', event => {
      if (event.target instanceof HTMLButtonElement && buttons.includes(event.target)) tabStop(event.target);
    }, { signal: events.signal });
    toolbar.addEventListener('keydown', event => {
      const index = buttons.indexOf(event.target as HTMLButtonElement);
      if (index === -1 || event.altKey || event.ctrlKey || event.metaKey) return;
      const direction = getComputedStyle(toolbar).direction === 'rtl' ? -1 : 1;
      const offsets = { ArrowLeft: -direction, ArrowRight: direction };
      let next: number;
      if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = buttons.length - 1;
      else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') next = (index + offsets[event.key] + buttons.length) % buttons.length;
      else return;
      event.preventDefault();
      buttons[next]?.focus();
    }, { signal: events.signal });
    return { destroy: () => events.abort() };
  }

  function openPhotoPicker() {
    if (!editor || !canAddPhoto || editor.view.composing) return;
    insertionPoint = editor.state.selection.to;
    photoError = '';
    picker.click();
  }

  function pasteContent(view: EditorView, event: ClipboardEvent) {
    event.preventDefault();
    if (disabled || busy || view.composing || !event.clipboardData) return true;
    const file = event.clipboardData.files[0];
    if (file) void addPhoto(file, view.state.selection.to);
    else {
      const text = event.clipboardData.getData('text/plain');
      if (text.length > 4 * pageTextLimit) {
        photoError = `Paste up to ${pageTextLimit} characters for a page.`;
      } else if (text) {
        photoError = '';
        view.pasteText(text);
      }
    }
    return true;
  }

  function dropPhoto(view: EditorView, event: DragEvent) {
    const file = event.dataTransfer?.files[0];
    if (!file) return false;
    event.preventDefault();
    const drop = view.posAtCoords({ left: event.clientX, top: event.clientY });
    void addPhoto(file, drop?.pos);
    return true;
  }

  async function addPhoto(file: File, position?: number) {
    if (!editor || disabled || busy || preparing) return;
    if (photoCount >= pagePhotoLimit) {
      photoError = `A page can hold ${pagePhotoLimit} photos.`;
      return;
    }
    const instance = editor;
    insertionPoint = position ?? instance.state.selection.to;
    preparing = true;
    photoError = '';
    try {
      const photo = await prepareJournalPhoto(file, lifetime.signal);
      if (lifetime.signal.aborted || disabled || busy) return;
      const change = insertJournalPhoto(instance.state, insertionPoint!, photo.id);
      photos.set(photo.id, photo);
      instance.view.dispatch(change);
      if (document.activeElement === document.body || document.activeElement === picker || document.activeElement === photoButton || instance.view.hasFocus()) instance.view.focus();
    } catch (error) {
      if (!lifetime.signal.aborted) photoError = error instanceof Error ? error.message : 'Could not add this photo.';
    } finally {
      insertionPoint = undefined;
      if (!lifetime.signal.aborted) preparing = false;
    }
  }

  function describePhoto(description: string) {
    if (!editor || disabled || busy) return;
    const selection = editor.state.selection;
    if (!(selection instanceof NodeSelection) || selection.node.type.name !== 'journalPhoto') return;
    const change = editor.state.tr.setNodeMarkup(selection.from, undefined, { ...selection.node.attrs, description });
    editor.view.dispatch(change.setSelection(NodeSelection.create(change.doc, selection.from)));
  }

  function removePhoto() {
    if (!editor || disabled || busy || !selectedPhoto) return;
    editor.view.dispatch(removeSelectedPhoto(editor.state));
    editor.view.focus();
  }
</script>

<form onsubmit={event => { event.preventDefault(); submit(); }}>
  <div class="composer-toolbar" role="toolbar" aria-label="Page formatting" aria-controls="journal-prose-editor"
    {...{ focusgroup: 'toolbar wrap' }} use:toolbarFallback>
    <div class="formatting" role="group" aria-label="Text formatting">
      {#each formatButtons as button (button.type)}
        <button type="button" aria-label={button.label} title={button.label} aria-keyshortcuts={'shortcut' in button ? button.shortcut : undefined}
          aria-disabled={disabled || busy} aria-pressed={formats.includes(button.type)}
          onmousedown={event => event.preventDefault()} onclick={event => format(button.type, event)}>
          <Icon name={button.icon} size={18}/>
        </button>
      {/each}
    </div>
    <span class="separator" role="separator" aria-orientation="vertical"></span>
    <button class="add-photo" type="button" bind:this={photoButton} aria-disabled={!canAddPhoto} title={photoCount >= pagePhotoLimit ? `Up to ${pagePhotoLimit} photos per page` : undefined}
      onmousedown={event => event.preventDefault()} onclick={openPhotoPicker}>
      <Icon name="photo" size={18}/><span>Add photo</span>
    </button>
  </div>
  <input type="file" hidden accept={photoFileTypes} bind:this={picker} aria-label="Choose a journal photo"
    onchange={event => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = '';
      if (file) void addPhoto(file, insertionPoint);
    }} oncancel={() => { insertionPoint = undefined; }}/>

  <div class="writing-area" bind:this={host} aria-busy={preparing} class:empty={!draft?.doc.content.some(block => block.type !== 'paragraph' || block.content?.length)}></div>
  {#if selectedPhoto}
    <div class="photo-options">
      <label class="field"><span>Photo description</span><input type="text" value={selectedPhoto.description} maxlength={photoDescriptionLimit} placeholder="Optional"
        spellcheck="false" {...{ autocorrect: 'off', writingsuggestions: 'false' }} disabled={busy || disabled}
        oninput={event => describePhoto(event.currentTarget.value)}
        onkeydown={event => { if (event.key === 'Enter' && !event.isComposing) event.preventDefault(); }}/></label>
      <button type="button" class="atlas-link" disabled={busy || disabled} onclick={removePhoto}>Remove photo</button>
    </div>
  {/if}
  <div class="save-footer">
    {#if photoError || saveError}<p class="editor-message" role="alert">{photoError || saveError}</p>{/if}
    {#if preparing}<p class="editor-message" role="status">Preparing photo…</p>{/if}
    <div class="save-row">
      <span class="count" class:over={textLength > pageTextLimit} aria-label={textLength + ' of ' + pageTextLimit + ' characters'}>{textLength} / {pageTextLimit}</span>
      <button type="submit" disabled={!canSave} class="atlas-primary">{busy ? 'Saving…' : 'Save page'}</button>
    </div>
  </div>
</form>

<style>
  form { display: flex; flex: 1; flex-direction: column; gap: var(--space-3); margin-top: var(--space-5); }
  .composer-toolbar, .formatting { display: flex; align-items: center; gap: .15rem; }
  .composer-toolbar { flex-wrap: wrap; align-self: start; }
  .composer-toolbar button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: .35rem;
    min-inline-size: 2rem;
    min-block-size: 2rem;
    padding-inline: .4rem;
    border: 1px solid transparent;
    border-radius: var(--radius-s);
    color: var(--ink-muted);
    background: transparent;
    font: 500 var(--ui-sm)/1.2 var(--font);
  }
  .composer-toolbar button[aria-pressed='true'] { color: var(--ink); background: var(--field); border-color: var(--line-strong); }
  .composer-toolbar button[aria-disabled='true'] { opacity: .55; cursor: default; }
  .composer-toolbar button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
  .separator { block-size: 1.2rem; border-inline-start: 1px solid var(--rule); margin-inline: .3rem; }
  @media (hover: hover) {
    .composer-toolbar button:hover:not([aria-disabled='true']) { color: var(--ink); background: var(--field); }
  }
  @media (pointer: coarse) {
    .composer-toolbar button { min-inline-size: 44px; min-block-size: 44px; }
  }
  .writing-area :global(.journal-prose) {
    position: relative;
    min-block-size: 8rem;
    padding-inline: .4rem;
    border-inline-start: 2px solid transparent;
    color: var(--ink);
    caret-color: var(--accent);
    font: 400 var(--text-lg)/2rem var(--font);
    background: repeating-linear-gradient(transparent 0 calc(2rem - 1px), color-mix(in srgb, var(--ink-subtle) 12%, transparent) calc(2rem - 1px) 2rem);
  }
  .writing-area :global(.journal-prose:focus) { outline: none; border-inline-start-color: var(--line-strong); }
  .writing-area :global(.journal-prose > p) { margin-block: 0; }
  .writing-area.empty :global(.journal-prose)::before {
    position: absolute;
    content: 'What would you like to remember?';
    color: var(--ink-subtle);
    font-style: italic;
    pointer-events: none;
  }
  .writing-area :global(.journal-photo.ProseMirror-selectednode) { outline: 2px solid var(--focus); outline-offset: 4px; }
  .writing-area :global(.journal-photo img) { max-block-size: min(14rem, 31dvh); }
  .photo-options { display: flex; flex-wrap: wrap; align-items: end; gap: var(--space-2); }
  .photo-options label { display: grid; flex: 1 1 12rem; gap: .2rem; font: 500 var(--ui-sm)/1.2 var(--font); }
  .photo-options input { min-block-size: 2rem; min-inline-size: 0; }
  .editor-message { color: var(--ink-muted); font-size: var(--ui-sm); }
  .editor-message[role='alert'], .count.over { color: var(--danger); }
  .save-footer { position: sticky; z-index: 1; inset-block-end: 0; margin-block-start: auto; padding-block: var(--space-2); border-block-start: 1px solid var(--rule); background: var(--paper); }
  .save-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--space-2); }
  .count { color: var(--ink-subtle); font-size: var(--ui-sm); }
</style>
