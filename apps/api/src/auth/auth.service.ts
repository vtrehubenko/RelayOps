import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash, randomBytes } from 'node:crypto';
import type { RegisterInput, LoginInput } from '@relayops/shared';
import { PrismaService } from '../database/prisma.service';
import { dummyPasswordHash, hashPassword, verifyPassword } from './password';

export const publicUser = { id: true, email: true, name: true } satisfies Prisma.UserSelect;
export const sessionLifetime = 7 * 24 * 60 * 60 * 1000;
export const tokenHash = (token: string): string =>
  createHash('sha256').update(token).digest('hex');

@Injectable()
export class AuthService {
  constructor(private readonly db: PrismaService) {}

  private newSession() {
    const token = randomBytes(32).toString('hex');
    return {
      token,
      data: { tokenHash: tokenHash(token), expiresAt: new Date(Date.now() + sessionLifetime) },
    };
  }

  async register(input: RegisterInput) {
    const passwordHash = await hashPassword(input.password);
    const session = this.newSession();
    try {
      const user = await this.db.user.create({
        data: {
          email: input.email,
          name: input.name,
          passwordHash,
          sessions: { create: session.data },
        },
        select: publicUser,
      });
      return { user, token: session.token, expiresAt: session.data.expiresAt };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('An account with this email already exists.');
      }
      throw error;
    }
  }

  async login(input: LoginInput) {
    const record = await this.db.user.findUnique({ where: { email: input.email } });
    const valid = await verifyPassword(input.password, record?.passwordHash ?? dummyPasswordHash);
    if (!record || !valid) throw new UnauthorizedException('Invalid email or password.');
    const session = this.newSession();
    await this.db.session.create({ data: { ...session.data, userId: record.id } });
    return {
      user: { id: record.id, email: record.email, name: record.name },
      token: session.token,
      expiresAt: session.data.expiresAt,
    };
  }

  async authenticate(token: unknown) {
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token))
      throw new UnauthorizedException('Authentication required.');
    const session = await this.db.session.findUnique({
      where: { tokenHash: tokenHash(token) },
      include: { user: { select: publicUser } },
    });
    if (!session || session.expiresAt <= new Date())
      throw new UnauthorizedException('Authentication required.');
    return session;
  }

  async revoke(token: unknown): Promise<void> {
    if (typeof token === 'string')
      await this.db.session.deleteMany({ where: { tokenHash: tokenHash(token) } });
  }
}
