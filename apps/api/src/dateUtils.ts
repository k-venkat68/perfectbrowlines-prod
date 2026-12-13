export function getBusinessDateString(
  date: Date = new Date(),
  timeZone: string = process.env.DEFAULT_TIMEZONE || 'America/Detroit'
): string {
  const dateParts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);
  const year = dateParts.find(part => part.type === 'year')?.value;
  const month = dateParts.find(part => part.type === 'month')?.value;
  const day = dateParts.find(part => part.type === 'day')?.value;

  if (!year || !month || !day) {
    throw new Error(`Could not determine business date in ${timeZone}.`);
  }

  return `${year}-${month}-${day}`;
}
