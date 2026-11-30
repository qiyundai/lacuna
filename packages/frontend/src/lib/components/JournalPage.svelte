<script lang="ts">
  import { journalPhotoUrl } from '$lib/journal-photo.js';
  import type { EntryData } from '$lib/api.js';
  import type { JournalBlock, JournalPhoto } from '$lib/journal-content.js';

  let { entry }: { entry: Pick<EntryData, 'body' | 'richContent'> } = $props();

  function photoSource(image: HTMLImageElement, photo: JournalPhoto) {
    let url = journalPhotoUrl(photo);
    image.src = url;
    return {
      update(next: JournalPhoto) {
        URL.revokeObjectURL(url);
        url = journalPhotoUrl(next);
        image.src = url;
      },
      destroy() {
        URL.revokeObjectURL(url);
      },
    };
  }
</script>

{#snippet blocks(items: JournalBlock[], photos: JournalPhoto[])}
  {#each items as item}
    {#if item.type === 'paragraph'}
      <p>{#each item.content ?? [] as run}{#if run.type === 'hardBreak'}<br/>{:else}
        {@const bold = run.marks?.some(mark => mark.type === 'bold')}
        {@const italic = run.marks?.some(mark => mark.type === 'italic')}
        {#if bold && italic}<strong><em>{run.text}</em></strong>{:else if bold}<strong>{run.text}</strong>{:else if italic}<em>{run.text}</em>{:else}{run.text}{/if}
      {/if}{/each}</p>
    {:else if item.type === 'bulletList' || item.type === 'orderedList'}
      <svelte:element this={item.type === 'bulletList' ? 'ul' : 'ol'} start={item.type === 'orderedList' ? item.attrs?.start : undefined}>
        {#each item.content as child}<li>{@render blocks(child.content, photos)}</li>{/each}
      </svelte:element>
    {:else}
      {@const photo = photos.find(photo => photo.id === item.attrs.id)}
      {#if photo}
        <figure class="journal-photo">
          <img use:photoSource={photo} width={photo.width} height={photo.height} alt={item.attrs.description.trim() || 'Journal photo'} decoding="async" draggable="false" />
        </figure>
      {/if}
    {/if}
  {/each}
{/snippet}

{#if entry.richContent}
  <div class="journal-prose">{@render blocks(entry.richContent.doc.content, entry.richContent.photos)}</div>
{:else}
  <p>{entry.body}</p>
{/if}
