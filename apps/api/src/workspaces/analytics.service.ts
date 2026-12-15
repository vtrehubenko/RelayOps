import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  AnalyticsDay,
  AnalyticsQuery,
  AnalyticsReport,
  EndpointFailures,
  ResponseStats,
} from '@relayops/shared';
import { PrismaService } from '../database/prisma.service';

type OutcomeGroup = {
  day: string | null;
  endpointId: string | null;
  name: string | null;
  successful: number;
  failed: number;
};
type Measurements = ResponseStats & Pick<AnalyticsReport, 'httpErrors'>;

function rates(events: number, successful: number, failed: number) {
  const completed = successful + failed;
  return {
    events,
    successful,
    failed,
    successRate: completed ? (100 * successful) / completed : null,
  };
}

@Injectable()
export class AnalyticsService {
  constructor(private readonly db: PrismaService) {}

  async report(
    workspaceId: string,
    { from, to, endpointId }: AnalyticsQuery,
  ): Promise<AnalyticsReport> {
    const start = Date.parse(from);
    const end = Date.parse(to) + 86400000;
    const since = new Date(start);
    const until = new Date(end);
    const endpoint = endpointId ? Prisma.sql`AND "endpointId" = ${endpointId}::uuid` : Prisma.empty;
    // Attempts carry the tenant and delivery IDs. Only join deliveries for a filtered report.
    const target = endpointId
      ? Prisma.sql`JOIN "Delivery" d
        ON d."workspaceId" = a."workspaceId" AND d.id = a."deliveryId"
        AND d."endpointId" = ${endpointId}::uuid`
      : Prisma.empty;
    const [events, outcomes, measurements] = await this.db.$transaction(
      async (tx) => {
        if (
          endpointId &&
          !(await tx.webhookEndpoint.findUnique({
            where: { workspaceId_id: { workspaceId, id: endpointId } },
            select: { id: true },
          }))
        )
          throw new NotFoundException('Endpoint not found.');

        const volumes = await tx.$queryRaw<{ day: string; events: number }[]>`
        SELECT to_char("receivedAt"::date, 'YYYY-MM-DD') AS day, count(*)::float8 AS events
        FROM "WebhookEvent"
        WHERE "workspaceId" = ${workspaceId}::uuid ${endpoint}
          AND "receivedAt" >= ${since} AND "receivedAt" < ${until}
        GROUP BY "receivedAt"::date`;

        // Compute both dimensions in one pass. Resolve endpoint names after aggregation.
        const groups = await tx.$queryRaw<OutcomeGroup[]>`
        WITH outcomes AS (
          SELECT "finishedAt"::date AS day, "endpointId",
            (count(*) FILTER (WHERE status = 'SUCCEEDED'))::float8 AS successful,
            (count(*) FILTER (WHERE status IN ('FAILED','DEAD_LETTERED')))::float8 AS failed
          FROM "Delivery"
          WHERE "workspaceId" = ${workspaceId}::uuid ${endpoint}
            AND "finishedAt" >= ${since} AND "finishedAt" < ${until}
            AND status IN ('SUCCEEDED','FAILED','DEAD_LETTERED')
          GROUP BY GROUPING SETS (("finishedAt"::date), ("endpointId"))
        )
        SELECT to_char(o.day, 'YYYY-MM-DD') AS day, o."endpointId", e.name, o.successful, o.failed
        FROM outcomes o LEFT JOIN "WebhookEndpoint" e
          ON e."workspaceId" = ${workspaceId}::uuid AND e.id = o."endpointId"`;

        const [stats] = await tx.$queryRaw<Measurements[]>`
        WITH responses AS (
          SELECT a."statusCode", a."durationMs"
          FROM "DeliveryAttempt" a ${target}
          WHERE a."workspaceId" = ${workspaceId}::uuid AND a."statusCode" IS NOT NULL
            AND a."finishedAt" >= ${since} AND a."finishedAt" < ${until}
        ), latency AS (
          SELECT count("durationMs")::float8 AS samples, avg("durationMs")::float8 AS mean,
            percentile_cont(ARRAY[0.50, 0.95, 0.99]) WITHIN GROUP (ORDER BY "durationMs") AS p
          FROM responses
        ), errors AS (
          SELECT "statusCode", count(*) AS count FROM responses
          WHERE "statusCode" BETWEEN 400 AND 599
          GROUP BY "statusCode" ORDER BY count DESC, "statusCode" LIMIT 10
        )
        SELECT samples, mean AS "averageMs", p[1] AS "p50Ms", p[2] AS "p95Ms", p[3] AS "p99Ms",
          COALESCE((SELECT jsonb_agg(errors ORDER BY count DESC, "statusCode") FROM errors), '[]') AS "httpErrors"
        FROM latency`;
        return [volumes, groups, stats!] as const;
      },
      { isolationLevel: 'RepeatableRead', timeout: 30000 },
    );

    const byDate = new Map(events.map((row) => [row.day, row.events]));
    const outcomesByDate = new Map<string, OutcomeGroup>();
    const endpoints: EndpointFailures[] = [];
    for (const row of outcomes) {
      if (row.day) outcomesByDate.set(row.day, row);
      if (row.endpointId && row.name !== null) {
        const { endpointId, name, successful, failed } = row;
        endpoints.push({
          endpointId,
          name,
          successful,
          failed,
          failureRate: (100 * failed) / (successful + failed),
        });
      }
    }
    endpoints.sort(
      (a, b) =>
        b.failureRate - a.failureRate ||
        b.failed - a.failed ||
        a.endpointId.localeCompare(b.endpointId),
    );
    const days: AnalyticsDay[] = [];
    let received = 0,
      succeeded = 0,
      failures = 0;
    for (let time = start; time < end; time += 86400000) {
      const day = new Date(time).toISOString().slice(0, 10);
      const volume = byDate.get(day) ?? 0;
      const { successful = 0, failed = 0 } = outcomesByDate.get(day) ?? {};
      days.push({ day, ...rates(volume, successful, failed) });
      received += volume;
      succeeded += successful;
      failures += failed;
    }
    const { httpErrors, ...latency } = measurements;
    return { days, totals: rates(received, succeeded, failures), endpoints, latency, httpErrors };
  }
}
