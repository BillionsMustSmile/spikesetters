const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const day = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const fullDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

/** "at 3:05 PM" or "tomorrow at 3:05 PM". */
export function formatReset(iso: string): string {
  const date = new Date(iso);
  return `${sameDay(date, new Date()) ? '' : 'tomorrow '}at ${time.format(date)}`;
}

/** The time today, otherwise the date. */
export function formatRecent(iso: string): string {
  const date = new Date(iso);
  return sameDay(date, new Date()) ? time.format(date) : day.format(date);
}

export const formatDate = (iso: string) => fullDay.format(new Date(iso));

/** "1 swipe" or "2 swipes". */
export const count = (number: number, noun: string, plural = `${noun}s`) => `${number} ${number === 1 ? noun : plural}`;
