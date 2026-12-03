<script lang="ts">
  import '../app.css';
  import { onMount } from 'svelte';
  import { aiAvailable } from '$lib/ai-release.js';
  import { backgroundBook } from '$lib/reflection-service.js';
  import { watchBrowserSync } from '$lib/browser-sync.js';
  import { requestDurableStorage } from '$lib/storage.js';
  import { session, hydrateSession, setAuthed, resetJournalData } from '$lib/stores/session.svelte.js';
  import { initWeather } from '$lib/stores/weather.svelte.js';
  import { beforeNavigate, pushState, replaceState } from '$app/navigation';
  import { availability, watchAvailability } from '$lib/availability.svelte.js';
  import LegalPage from '$lib/components/LegalPage.svelte';
  import TravelJournal from '$lib/components/TravelJournal.svelte';
  import { page } from '$app/state';
  import VaultGate from '$lib/components/VaultGate.svelte';
  import ValleyLoading from '$lib/components/ValleyLoading.svelte';
  import AlbumPlayer from '$lib/components/AlbumPlayer.svelte';
  import { vaultStore, vaultRequest, loadVault, didLock } from '$lib/stores/vault.svelte.js';

  let { children } = $props();

  let loadError = $state('');
  let mounted = $state(false);
  const publicPages = {
    '/': {title: 'Lacuna — a free private journal that grows a city', description: 'Write in a free, encrypted browser journal. Your pages become places in a river city. Open a building to reread an entry, or explore the example city without an account.'},
    '/privacy': {title: 'Privacy at Lacuna', description: 'How Lacuna encrypts journal entries in your browser, stores photos, and handles optional encrypted sync and backups.'},
    '/terms': {title: 'Terms of Service · Lacuna', description: 'Read the terms for using the Lacuna browser journal, including regional availability, account responsibilities, and optional services.'}
  };
  const publicPath = $derived(page.url.pathname.replace(/\/$/, '') || '/');
  const metadata = $derived(publicPages[publicPath as keyof typeof publicPages]);

  const publicLegal = $derived(page.route.id === '/privacy' || page.route.id === '/terms');
  const legal = $derived(publicLegal ? undefined : page.state.legal);

  beforeNavigate(navigation => {
    const url = navigation.to?.url;
    if (navigation.type !== 'link' || !url || url.origin !== location.origin || publicLegal) return;
    const kind = url.pathname === '/privacy' ? 'privacy' : url.pathname === '/terms' ? 'terms' : undefined;
    if (!kind) return;
    navigation.cancel();
    if (legal) replaceState(url, { legal: kind });
    else pushState(url, { legal: kind });
  });

  $effect(() => {
    if (!availability.confirmedOnline || page.route.id !== '/' || !vaultStore.status || vaultStore.status.locked || vaultStore.status.deviceOnly || legal) return;
    const stopSync = watchBrowserSync();
    const stopBook = aiAvailable ? backgroundBook() : undefined;
    return () => { stopBook?.(); stopSync(); };
  });

  onMount(() => {
    mounted = true;
    hydrateSession();
    const stopRegion = watchAvailability();
    window.addEventListener('lacuna:sync-applied', resetJournalData);
    initWeather();
    setAuthed({ id: 'this-browser', email: 'on this device' });
    loadVault().catch(err => { loadError = err instanceof Error ? err.message : 'Could not open browser storage.'; });
    const permissionChanged = () => { void loadVault().catch(() => {}); };
    window.addEventListener('lacuna:journal-changed', permissionChanged);
    const keepJournal = (event: Event) => { if ((event as CustomEvent<{ saved?: boolean }>).detail?.saved) void requestDurableStorage(); };
    window.addEventListener('lacuna:journal-changed', keepJournal);
    window.addEventListener('lacuna:locked', didLock);
    let lastActivity = 0;
    const activity = () => {
      if (session.status !== 'authed' || vaultStore.status?.locked || Date.now() - lastActivity < 15000) return;
      lastActivity = Date.now(); vaultRequest('vault/activity', 'POST').catch(() => {});
    };
    const activityEvents = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchmove'];
    for (const event of activityEvents) window.addEventListener(event, activity, { passive: true });
    const timer = setInterval(() => { if (session.status === 'authed') loadVault().catch(() => {}); }, 5000);
    return () => {
      stopRegion();
      window.removeEventListener('lacuna:journal-changed', permissionChanged);
      window.removeEventListener('lacuna:journal-changed', keepJournal);
      window.removeEventListener('lacuna:sync-applied', resetJournalData);
      clearInterval(timer); window.removeEventListener('lacuna:locked', didLock);
      for (const event of activityEvents) window.removeEventListener(event, activity);
    };
  });
</script>

<svelte:head>
  {#if metadata}
    <title>{metadata.title}</title>
    <meta name="description" content={metadata.description}/>
    <link rel="canonical" href={'https://lacuna.quietatlas.io' + publicPath}/>
    <meta property="og:url" content={'https://lacuna.quietatlas.io' + publicPath}/>
    <meta property="og:title" content={metadata.title}/>
    <meta property="og:description" content={metadata.description}/>
  {:else}
    <meta name="robots" content="noindex"/>
  {/if}
</svelte:head>
<AlbumPlayer/>
{#if publicLegal}
  {@render children()}
{:else if page.route.id === '/billing' || page.route.id?.startsWith('/studio/')}
  {#if mounted}{@render children()}{:else}<ValleyLoading label="Opening Lacuna…"/>{/if}
{:else if !mounted && publicPath === '/'}
  <main class="valley-loading public-intro">
    <h1 class="imprint">Lacuna</h1>
    <p>A private journal that grows a city, one page at a time.</p>
    <p>Write in your browser, then open a building to reread its page. Your journal is encrypted on this device.</p>
    <nav aria-label="About Lacuna"><a href="/privacy">Privacy</a> · <a href="/terms">Terms of service</a></nav>
    <noscript>Enable JavaScript to write or visit the example city.</noscript>
  </main>
{:else if page.status >= 400}
  {@render children()}
{:else if !vaultStore.status || availability.access === 'checking'}
  {#if loadError}
    <div class="vault-loading" role="alert">{loadError}<button class="atlas-link" onclick={()=>{loadError='';loadVault().catch(e=>loadError=e.message);}}>Try again</button></div>
  {:else}
    <ValleyLoading label="Opening your journal…"/>
  {/if}
{:else if vaultStore.status.locked}
  <VaultGate limited={availability.access === 'limited' || (availability.access === 'offline' && !vaultStore.status.exists)}/>
{:else if availability.access === 'limited'}
  <TravelJournal/>
{:else}
  {@render children()}
{/if}
{#if legal}
  <dialog class="legal" aria-label={legal === 'terms' ? 'Terms of Service' : 'Privacy at Lacuna'} {@attach dialog => dialog.showModal()} oncancel={event => {event.preventDefault();history.back();}}>
    <LegalPage kind={legal} back={() => history.back()}/>
  </dialog>
{/if}
<style>
  .public-intro p{max-width:42ch}
  .public-intro a{text-decoration:underline}
  .legal{position:fixed;inset:0;margin:0;border:0;padding:0;width:100%;height:100%;max-width:none;max-height:none;background:var(--paper);overscroll-behavior:contain}
  .legal::backdrop{background:var(--paper);overflow:hidden;overscroll-behavior:contain}
  .vault-loading{display:grid;place-content:center;justify-items:center;gap:var(--space-4);height:100%;padding:var(--gutter);background:var(--valley);color:var(--ink);font:400 var(--text-lg)/var(--lh-ui) var(--font);text-align:center}
</style>
