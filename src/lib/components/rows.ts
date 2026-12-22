/** Arrow-key movement between focusable table rows. */
export function moveRow(e: KeyboardEvent, activate: () => void) {
  const row = e.currentTarget as HTMLElement;
  if (e.key === 'Enter' || e.key === ' ') {
    if (e.target !== row) return;
    e.preventDefault();
    activate();
    return;
  }
  const next =
    e.key === 'ArrowDown' ? row.nextElementSibling : e.key === 'ArrowUp' ? row.previousElementSibling : null;
  if (next instanceof HTMLElement) {
    e.preventDefault();
    next.focus();
    next.click();
  }
}
