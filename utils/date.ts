// ============================================================
// Date helpers shared across background, UI, and tests
// ============================================================

/** Get local date string as YYYY-MM-DD */
export function getLocalDateString(d: Date | number = new Date()): string {
  const date = typeof d === 'number' ? new Date(d) : d;
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
