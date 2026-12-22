import type { FindingRow } from '../stores/surveyor.svelte';
import type { Severity } from '../types';

export class FindingFilter {
  text = $state('');
  hidden = $state<Severity[]>([]);
  exploitOnly = $state(false);

  toggle(s: Severity) {
    this.hidden = this.hidden.includes(s) ? this.hidden.filter((x) => x !== s) : [...this.hidden, s];
  }

  clear() {
    this.text = '';
    this.hidden = [];
    this.exploitOnly = false;
  }

  apply(rows: FindingRow[]): FindingRow[] {
    const q = this.text.trim().toLowerCase();
    return rows.filter(
      ({ host, finding }) =>
        !this.hidden.includes(finding.severity) &&
        (!this.exploitOnly || finding.exploitAvailable) &&
        (!q ||
          [finding.id, finding.title, finding.service, finding.port, host.ip, host.hostname].join(' ').toLowerCase().includes(q)),
    );
  }
}
