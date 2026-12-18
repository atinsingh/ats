import type { EndReason, ScreenJob, ScreenMode, ScreenState, Turn } from './screen';

/**
 * Representative AI screens until the voice service and screen store are connected. Fictional
 * people and clients, matching the samples on other screens.
 */
export const representativeJob = (): ScreenJob => ({
  title: 'Senior Java Developer',
  employment: 'contract',
  location: 'hybrid in Toronto, two days a week in the office',
  country: 'Canada',
  payRange: '$85 to $95 an hour',
  requirements: [
    { id: 'java', requirement: 'Java 17 and Spring Boot in production', mustHave: true },
    { id: 'kafka', requirement: 'Kafka or another event streaming platform', mustHave: true },
    { id: 'payments', requirement: 'payments or banking systems', mustHave: true },
    { id: 'aws', requirement: 'AWS', mustHave: false },
    { id: 'k8s', requirement: 'Kubernetes', mustHave: false },
    { id: 'mentoring', requirement: 'mentoring junior developers', mustHave: false },
  ],
});

export interface ScreenRow {
  id: string;
  candidate: string;
  job: string;
  mode: ScreenMode;
  state: ScreenState;
  /** Days ago the invite went out. */
  sentDaysAgo: number;
  /** Booked call time, local, for display. */
  when?: string;
  ended?: EndReason;
  turns?: Turn[];
}

const t = (speaker: Turn['speaker'], questionId: string, at: number, text: string): Turn => ({
  speaker,
  questionId,
  at,
  text,
});

export const representativeScreens = (): ScreenRow[] => [
  {
    id: 's1',
    candidate: 'Daniel Okafor',
    job: 'Senior Java Developer',
    mode: 'browser',
    state: 'completed',
    sentDaysAgo: 1,
    ended: 'completed',
    turns: [
      t('candidate', 'disclosure', 22, 'Yes, that is fine.'),
      t(
        'candidate',
        'req-java',
        41,
        'At Northwind Bank I led the move of our card authorisation service to Java 17 and Spring Boot 3. I wrote most of the retry and idempotency code and we ran it at about 1,200 requests a second.',
      ),
      t(
        'candidate',
        'req-kafka',
        118,
        'We used Kafka for card events. I designed the topic layout and the dead letter handling, and I was on call for it.',
      ),
      t(
        'candidate',
        'req-payments',
        190,
        'Four years on card payments, so authorisations, reversals and chargebacks.',
      ),
      t('candidate', 'req-aws', 251, 'Some, mostly EKS and RDS, nothing deep.'),
      t('candidate', 'fact-work-entitlement', 300, 'Yes.'),
      t('candidate', 'fact-availability', 318, 'Two weeks notice, so early January.'),
      t('candidate', 'fact-pay', 340, 'Ninety works for me.'),
      t('candidate', 'fact-location', 362, 'Two days in Toronto is fine.'),
      t(
        'candidate',
        'candidate-questions',
        380,
        'Is the contract likely to extend past six months?',
      ),
      t('ai', 'close', 545, 'Thank you.'),
    ],
  },
  {
    id: 's2',
    candidate: 'Ana Souza',
    job: 'Senior Java Developer',
    mode: 'phone',
    state: 'asked-for-person',
    sentDaysAgo: 2,
    ended: 'asked-for-person',
    turns: [
      t('candidate', 'disclosure', 20, 'Okay.'),
      t('candidate', 'req-java', 38, 'Mostly Java 11, some Spring.'),
      t(
        'candidate',
        'req-kafka',
        70,
        "Actually I'd rather talk to a person about this role, can someone call me?",
      ),
    ],
  },
  {
    id: 's3',
    candidate: 'Wei Zhang',
    job: 'Senior Java Developer',
    mode: 'phone',
    state: 'booked',
    sentDaysAgo: 0,
    when: 'Tomorrow 10:30 AM',
  },
  {
    id: 's4',
    candidate: 'Chloe Martin',
    job: 'Senior Java Developer',
    mode: 'browser',
    state: 'invited',
    sentDaysAgo: 3,
  },
];
