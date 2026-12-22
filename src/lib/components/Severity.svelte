<script lang="ts">
  import { SEVERITY_LABEL, severityVar } from '../format';
  import type { Severity } from '../types';

  let { value, label = SEVERITY_LABEL[value] }: { value: Severity; label?: string } = $props();
</script>

<span class="sev"><i style:background={severityVar(value)}></i>{label}</span>

<style>
  .sev {
    display: inline-flex;
    align-items: center;
    gap: 7px;
  }
  i {
    width: 9px;
    height: 9px;
    border-radius: 2px;
    flex: none;
  }
</style>
