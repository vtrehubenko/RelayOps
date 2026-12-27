import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import { z } from 'zod';
import type { LiveChange } from '@relayops/shared';
import { tokenHash } from '../auth/auth.service';
import { cookieName } from '../auth/session-cookie';
import { PrismaService } from '../database/prisma.service';
import { LiveBus } from './live-bus';

interface Peer {
  workspaceId: string;
  hash: string;
  alive: boolean;
  pending: Map<LiveChange['type'], LiveChange>;
  checking: boolean;
}

@Injectable()
export class LiveGateway implements OnModuleInit, OnModuleDestroy {
  private readonly server = new WebSocketServer({
    noServer: true,
    maxPayload: 1024,
    perMessageDeflate: false,
  });
  private readonly peers = new Map<WebSocket, Peer>();
  private ready = false;
  private http?: Server;
  private flush?: NodeJS.Timeout;
  private heartbeat?: NodeJS.Timeout;

  constructor(
    private readonly host: HttpAdapterHost,
    private readonly config: ConfigService,
    private readonly db: PrismaService,
    private readonly bus: LiveBus,
  ) {}

  onModuleInit() {
    this.http = this.host.httpAdapter.getHttpServer() as Server;
    this.http.on('upgrade', this.upgrade);
    this.bus.subscribe(
      (message) => {
        for (const peer of this.peers.values()) {
          if (peer.workspaceId === message.workspaceId) peer.pending.set(message.type, message);
        }
      },
      (ready) => {
        this.ready = ready;
        if (!ready) for (const ws of this.peers.keys()) ws.close(1013, 'Updates unavailable');
      },
    );
    this.flush = setInterval(() => {
      for (const [ws, peer] of this.peers)
        if (peer.pending.size) void this.deliver(ws, peer, false);
    }, 200);
    this.heartbeat = setInterval(() => {
      for (const [ws, peer] of this.peers) {
        if (!peer.alive) {
          ws.terminate();
          continue;
        }
        peer.alive = false;
        ws.ping();
        void this.deliver(ws, peer, true);
      }
    }, 30000);
  }

  private authorized(hash: string, workspaceId: string) {
    return this.db.session.findFirst({
      where: {
        tokenHash: hash,
        expiresAt: { gt: new Date() },
        user: { memberships: { some: { workspaceId } } },
      },
      select: { id: true },
    });
  }

  private readonly upgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    socket.on('error', () => socket.destroy());
    const reject = (code: string) =>
      socket.end('HTTP/1.1 ' + code + '\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    const id = z.uuid().safeParse(/^\/live\/([^/?]+)$/.exec(req.url ?? '')?.[1]);
    if (!id.success) {
      reject('404 Not Found');
      return;
    }
    if (req.headers.origin !== this.config.getOrThrow<string>('WEB_ORIGIN')) {
      reject('403 Forbidden');
      return;
    }
    const name = cookieName(this.config.get('NODE_ENV') === 'production') + '=';
    const token = req.headers.cookie
      ?.split(';')
      .map((value) => value.trim())
      .find((value) => value.startsWith(name))
      ?.slice(name.length);
    if (!token || !/^[a-f0-9]{64}$/.test(token)) {
      reject('401 Unauthorized');
      return;
    }
    const hash = tokenHash(token);
    const workspaceId = id.data.toLowerCase();
    void this.authorized(hash, workspaceId)
      .then((session) => {
        if (socket.destroyed) return;
        if (!session) {
          reject('403 Forbidden');
          return;
        }
        if (!this.ready || !this.http) {
          reject('503 Service Unavailable');
          return;
        }
        let open = 0;
        for (const peer of this.peers.values()) if (peer.hash === hash) open++;
        if (open >= 8 || this.peers.size >= 1000) {
          reject('429 Too Many Requests');
          return;
        }
        this.server.handleUpgrade(req, socket, head, (ws) => {
          const peer: Peer = {
            workspaceId,
            hash,
            alive: true,
            checking: false,
            pending: new Map(),
          };
          this.peers.set(ws, peer);
          ws.on('error', () => ws.terminate());
          ws.on('close', () => this.peers.delete(ws));
          ws.on('pong', () => {
            peer.alive = true;
          });
          ws.on('message', () => ws.close(1008, 'Read-only subscription'));
          ws.send(JSON.stringify({ type: 'ready', workspaceId }));
        });
      })
      .catch(() => socket.destroy());
  };

  private async deliver(ws: WebSocket, peer: Peer, sync: boolean) {
    if (peer.checking || ws.readyState !== WebSocket.OPEN) return;
    peer.checking = true;
    // Keep at most one hint per kind while checking current session and membership.
    const batch = [...peer.pending.values()];
    peer.pending.clear();
    try {
      if (!(await this.authorized(peer.hash, peer.workspaceId))) {
        ws.close(4003, 'Access expired');
        return;
      }
      if (ws.readyState !== WebSocket.OPEN) return;
      if (ws.bufferedAmount > 16384) {
        ws.terminate();
        return;
      }
      for (const hint of batch) ws.send(JSON.stringify(hint));
      if (sync) ws.send(JSON.stringify({ type: 'sync', workspaceId: peer.workspaceId }));
    } catch {
      ws.close(1013, 'Updates unavailable');
    } finally {
      peer.checking = false;
    }
  }

  drain() {
    this.ready = false;
    for (const ws of this.peers.keys()) ws.close(1001, 'Server shutting down');
  }

  onModuleDestroy() {
    clearInterval(this.flush);
    clearInterval(this.heartbeat);
    this.http?.off('upgrade', this.upgrade);
    this.http = undefined;
    for (const ws of this.peers.keys()) ws.terminate();
    this.server.close();
  }
}
