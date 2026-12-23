import type { ClientResponsiveness } from '@jobocate/api-sdk';

/**
 * One line on how quickly a client answers its shortlist links (IATS-271), or null with no links
 * in the window. Pure, so node --test loads it directly.
 */
export function responsivenessText(r: ClientResponsiveness): string | null {
  if (r.links === 0) return null;
  const window = `${r.windowDays} days`;
  const h = r.medianHoursToFirstAnswer;
  const usually =
    h === null
      ? `No shortlist answered yet in ${window}`
      : h < 1
        ? 'Usually answers within the hour'
        : h < 20
          ? `Usually answers in about ${Math.round(h)} hours`
          : h < 36
            ? 'Usually answers in about a day'
            : `Usually answers in about ${Math.round(h / 24)} days`;
  const late = r.answeredLate + r.unansweredLate;
  const lateText = late === 0 ? `none late in ${window}` : `${late} late in ${window}`;
  const still = r.unansweredLate ? `, ${r.unansweredLate} still unanswered` : '';
  return `${usually} · ${lateText}${still}`;
}
