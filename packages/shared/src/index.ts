export * from './auth';
export * from './endpoints';
export * from './events';
export * from './deliveries';
export * from './live';
export * from './analytics';
export * from './integrations';

export interface DashboardSummary {
  receivedEvents: number;
  successfulDeliveries: number;
  failedDeliveries: number;
  successRate: number | null;
  averageResponseMs: number | null;
  activeEndpoints: number;
  pendingJobs: number;
  traffic: { day: string; count: number }[];
}

export interface HealthResponse {
  status: 'ok';
  service: 'relayops-api';
  timestamp: string;
}

export function isHealthResponse(value: unknown): value is HealthResponse {
  if (typeof value !== 'object' || value === null) return false;
  return (
    'status' in value &&
    value.status === 'ok' &&
    'service' in value &&
    value.service === 'relayops-api' &&
    'timestamp' in value &&
    typeof value.timestamp === 'string' &&
    Number.isFinite(Date.parse(value.timestamp))
  );
}
