<script lang="ts">
  import { messageLog } from './lib/log.svelte'
  import { canSave, savePayload } from './lib/share'
  import Sketch from './parts/Sketch.svelte'

  const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
</script>

{#if messageLog.entries.length === 0}
  <p class="empty">Nothing sent or received yet.</p>
{:else}
  <ol>
    {#each messageLog.entries as e (e.id)}
      <li class={e.direction}>
        <div class="meta">
          <span class="dir">{e.direction === 'sent' ? 'sent' : 'received'}</span>
          <time datetime={new Date(e.at).toISOString()}>{time.format(e.at)}</time>
          {#if e.payload?.from && e.direction === 'received'}<span class="from">from {e.payload.from}</span>{/if}
          {#if e.via}<span>{e.via}</span>{/if}
          {#if e.repeats}<span>×{e.repeats + 1}</span>{/if}
        </div>
        {#if e.photoUrl}
          <div class="text media"><img src={e.photoUrl} alt={e.text} /></div>
        {:else if e.payload?.kind === 'doodle'}
          <div class="text media"><Sketch doodle={e.payload.doodle} label={e.text} /></div>
        {:else}
          <div class="text">{e.text}</div>
        {/if}
        {#if canSave(e.payload)}
          <button class="save" onclick={() => savePayload(e.payload!)}>Save</button>
        {/if}
      </li>
    {/each}
  </ol>
  <button class="clear" onclick={() => messageLog.clear()}>Clear log</button>
{/if}

<style>
  .empty {
    margin: 0;
    color: var(--green-dim);
  }

  ol {
    flex: 1;
    min-height: 0;
    margin: 0;
    padding: 0;
    list-style: none;
    overflow-y: auto;
  }

  li {
    padding: var(--s2) 0;
    border-top: 1px solid var(--green-faint);
  }

  .meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0 var(--s3);
    font-size: 11px;
    line-height: 16px;
    color: var(--green-dim);
  }

  .dir {
    color: var(--green);
  }

  .text {
    font-size: 16px;
    line-height: 24px;
    color: var(--white);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  img {
    display: block;
    height: 72px;
    margin-top: var(--s1);
    border: 1px solid var(--green-dim);
  }

  .from {
    color: var(--white);
  }

  li {
    position: relative;
  }

  .save {
    position: absolute;
    right: 0;
    bottom: var(--s2);
    height: 28px;
    padding: 0 var(--s2);
    border: 1px solid var(--green-dim);
    border-radius: 4px;
    background: var(--screen);
    font-size: 11px;
    color: var(--green);
  }

  .clear {
    align-self: flex-start;
    height: 32px;
    padding: 0 var(--s2);
    border: 1px solid var(--green-dim);
    border-radius: 4px;
    background: var(--screen);
    font-size: 11px;
    color: var(--green);
  }
</style>
