import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { isUtf8 } from 'node:buffer';
import { z } from 'zod';
import type { EventListQuery, EventSummary, EventPage, EventDetails } from '@relayops/shared';
import { PrismaService } from '../database/prisma.service';

const summarySelect = {
  id: true,
  endpointId: true,
  receivedAt: true,
  contentType: true,
  bodyFormat: true,
  bodySize: true,
  signatureVerified: true,
  idempotencyKeyHash: true,
  endpoint: { select: { name: true } },
} satisfies Prisma.WebhookEventSelect;
type SummaryRow = Prisma.WebhookEventGetPayload<{ select: typeof summarySelect }>;
function summary(row: SummaryRow): EventSummary {
  return {
    id: row.id,
    endpointId: row.endpointId,
    endpointName: row.endpoint.name,
    receivedAt: row.receivedAt.toISOString(),
    contentType: row.contentType,
    bodyFormat: row.bodyFormat,
    bodySize: row.bodySize,
    signatureVerified: row.signatureVerified,
    hasIdempotencyKey: row.idempotencyKeyHash !== null,
  };
}
@Injectable()
export class EventsService {
  constructor(private readonly db: PrismaService) {}
  async list(workspaceId: string, input: EventListQuery): Promise<EventPage> {
    const where: Prisma.WebhookEventWhereInput = { workspaceId, endpointId: input.endpointId };
    const order = input.order ?? 'desc';
    const compare = order === 'asc' ? 'gt' : 'lt';
    if (input.search) {
      const term = input.search;
      where.AND = {
        OR: [
          {
            endpoint: { name: { contains: term.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' } },
          },
          ...(z.uuid().safeParse(term).success ? [{ id: term }] : []),
        ],
      };
    }
    if (input.failedOnly)
      where.deliveries = { some: { status: { in: ['FAILED', 'DEAD_LETTERED'] } } };
    if (
      input.endpointId &&
      !(await this.db.webhookEndpoint.findFirst({
        where: { workspaceId, id: input.endpointId },
        select: { id: true },
      }))
    )
      throw new NotFoundException('Endpoint not found.');
    if (input.cursor) {
      const cursor = await this.db.webhookEvent.findFirst({
        where: { ...where, id: input.cursor },
        select: { receivedAt: true, id: true },
      });
      if (!cursor) throw new NotFoundException('Event cursor not found.');
      where.OR = [
        { receivedAt: { [compare]: cursor.receivedAt } },
        { receivedAt: cursor.receivedAt, id: { [compare]: cursor.id } },
      ];
    }
    const rows = await this.db.webhookEvent.findMany({
      where,
      select: summarySelect,
      orderBy: [{ receivedAt: order }, { id: order }],
      take: input.limit + 1,
    });
    const items = rows.slice(0, input.limit).map(summary);
    return { items, nextCursor: rows.length > input.limit ? items.at(-1)!.id : null };
  }
  async details(workspaceId: string, id: string): Promise<EventDetails> {
    const row = await this.db.webhookEvent.findFirst({
      where: { workspaceId, id },
      select: {
        ...summarySelect,
        headers: true,
        rawBody: true,
        bodySha256: true,
        payloadPurgedAt: true,
      },
    });
    if (!row) throw new NotFoundException('Event not found.');
    const body = Buffer.from(row.rawBody);
    const headers: Record<string, string> = {};
    if (row.headers && typeof row.headers === 'object' && !Array.isArray(row.headers)) {
      for (const [key, value] of Object.entries(row.headers))
        if (typeof value === 'string') headers[key] = value;
    }
    return {
      ...summary(row),
      headers,
      bodySha256: row.bodySha256,
      payloadPurgedAt: row.payloadPurgedAt?.toISOString() ?? null,
      bodyText: !row.payloadPurgedAt && isUtf8(body) ? body.toString('utf8') : null,
      bodyBase64: row.payloadPurgedAt ? null : body.toString('base64'),
    };
  }
}
