<script lang="ts">
  import { deleteSnapshot, openSnapshot } from '../actions';
  import { dateTime, plural } from '../format';
  import { store } from '../stores/surveyor.svelte';
  import Dialog from './Dialog.svelte';

  let confirming = $state<string | null>(null);
</script>

<Dialog title="Snapshots" width={620} onclose={() => (store.dialog = null)}>
  <p>Every finished scan is saved here. The 50 most recent are kept.</p>
  <ul>
    {#each store.snapshots as s (s.id)}
      <li>
        <div class="what">
          <strong>{s.label}</strong>
          <span>{dateTime(s.createdAt)}, {plural(s.hostCount, 'host')}, {plural(s.vulnCount, 'finding')}</span>
        </div>
        {#if confirming === s.id}
          <span class="ask">Delete for good?</span>
          <button class="btn small danger" onclick={() => deleteSnapshot(s)}>Delete</button>
          <button class="btn small" onclick={() => (confirming = null)}>Keep</button>
        {:else}
          <button class="btn small" disabled={store.scanning} onclick={() => openSnapshot(s)}>Open</button>
          <button class="btn small quiet" onclick={() => (confirming = s.id)}>Delete</button>
        {/if}
      </li>
    {:else}
      <li class="muted">No snapshots yet.</li>
    {/each}
  </ul>
</Dialog>

<style>
  p {
    color: var(--text-2);
  }
  ul {
    margin: 12px 0 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 50px;
    border-top: 1px solid var(--line);
  }
  .what {
    flex: 1;
    min-width: 0;
  }
  .what strong {
    display: block;
    overflow: hidden;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .what span {
    color: var(--text-2);
    font-size: 12px;
  }
  .ask {
    color: var(--text-2);
  }
</style>
