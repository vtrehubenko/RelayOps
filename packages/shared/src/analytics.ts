import { z } from 'zod';

export const maxReportDays = 366;
const date = z.iso.date().refine((value) => !value.startsWith('0000-'));
export const analyticsQuerySchema = z
  .object({
    from: date,
    to: date,
    endpointId: z.uuid().optional(),
  })
  .strict()
  .refine(({ from, to }) => from <= to, 'Start date must be on or before end date.')
  .refine(
    ({ from, to }) => Date.parse(to) - Date.parse(from) < maxReportDays * 86400000,
    'Choose up to 366 days.',
  );

export type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;

interface Outcomes {
  successful: number;
  failed: number;
}
export interface AnalyticsDay extends Outcomes {
  day: string;
  events: number;
  successRate: number | null;
}
export interface EndpointFailures extends Outcomes {
  endpointId: string;
  name: string;
  failureRate: number;
}
export interface ResponseStats {
  samples: number;
  averageMs: number | null;
  p50Ms: number | null;
  p95Ms: number | null;
  p99Ms: number | null;
}
export interface AnalyticsReport {
  totals: Omit<AnalyticsDay, 'day'>;
  days: AnalyticsDay[];
  endpoints: EndpointFailures[];
  latency: ResponseStats;
  httpErrors: { statusCode: number; count: number }[];
}
