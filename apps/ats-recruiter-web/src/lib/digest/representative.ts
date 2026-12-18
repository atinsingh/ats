import type { DigestInputs } from './digest';

/**
 * Representative digest inputs until the digest reads live replies, submittals and orders.
 * Fictional people and clients, matching the samples on other screens.
 */
export const representativeDigestInputs = (): DigestInputs => ({
  interviewsToday: [
    { candidate: 'Priya Raman', client: 'Northwind Bank', time: '14:00' },
    { candidate: 'Marcus Lee', client: 'Halcyon Health', time: '10:30' },
  ],
  replies: [
    { name: 'Ana Souza', job: 'Senior Java Developer', label: 'question' },
    { name: 'Daniel Okafor', job: 'Data Engineer', label: 'interested' },
    { name: 'Chloe Martin', job: 'Business Analyst', label: 'not-now' },
  ],
  submittalsWaiting: [
    { candidate: 'Wei Zhang', client: 'Northwind Bank', days: 5 },
    { candidate: 'Sofia Rossi', client: 'Brightline Logistics', days: 2 },
  ],
  ordersWithoutShortlist: [
    { job: 'Cloud Security Architect', client: 'Halcyon Health', openDays: 3 },
  ],
  trustFlags: 2,
  reviewWaiting: 14,
});
