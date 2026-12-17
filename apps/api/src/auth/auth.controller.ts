import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBody, ApiCookieAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { loginSchema, registerSchema, type LoginInput, type RegisterInput } from '@relayops/shared';
import { InputPipe } from '../common/input.pipe';
import { AuthService } from './auth.service';
import { AuthGuard, type AuthRequest } from './auth.guard';
import { AuthRateGuard } from './auth-rate.guard';
import { cookieName, cookieOptions } from './session-cookie';
import { UserDto } from './user.dto';

const credentials = {
  email: { type: 'string', format: 'email' },
  password: { type: 'string', minLength: 12, maxLength: 128, writeOnly: true },
} as const;

@ApiTags('auth')
@ApiResponse({ status: 400, description: 'Invalid input' })
@ApiResponse({
  status: 403,
  description: 'Untrusted origin or missing X-RelayOps-Client: web header',
})
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService,
  ) {}
  private get production(): boolean {
    return this.config.get('NODE_ENV') === 'production';
  }
  private async setSession(
    response: Response,
    request: Request,
    result: Awaited<ReturnType<AuthService['login']>>,
  ) {
    const cookies = request.cookies as Record<string, unknown> | undefined;
    await this.auth.revoke(cookies?.[cookieName(this.production)]);
    response.cookie(cookieName(this.production), result.token, {
      ...cookieOptions(this.production),
      expires: result.expiresAt,
    });
    return result.user;
  }

  @Post('register')
  @UseGuards(AuthRateGuard)
  @ApiOperation({ summary: 'Register and start an authenticated session' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['email', 'password', 'name'],
      properties: { ...credentials, name: { type: 'string', maxLength: 80 } },
    },
  })
  @ApiResponse({
    status: 201,
    type: UserDto,
    description: 'Public user profile; session set in HttpOnly cookie',
  })
  @ApiResponse({ status: 409, description: 'Email is already registered' })
  @ApiResponse({ status: 429, description: 'Authentication rate limit exceeded' })
  async register(
    @Body(new InputPipe(registerSchema)) input: RegisterInput,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (!this.config.get<boolean>('ALLOW_REGISTRATION'))
      throw new ForbiddenException('Registration is closed.');
    return this.setSession(response, request, await this.auth.register(input));
  }

  @Post('login')
  @HttpCode(200)
  @UseGuards(AuthRateGuard)
  @ApiBody({ schema: { type: 'object', required: ['email', 'password'], properties: credentials } })
  @ApiResponse({ status: 200, type: UserDto, description: 'Public user profile; session rotated' })
  @ApiResponse({ status: 401, description: 'Invalid email or password' })
  @ApiResponse({ status: 429, description: 'Authentication rate limit exceeded' })
  async login(
    @Body(new InputPipe(loginSchema)) input: LoginInput,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.setSession(response, request, await this.auth.login(input));
  }

  @Post('logout')
  @HttpCode(204)
  @ApiResponse({ status: 204, description: 'Current session revoked; cookie cleared (idempotent)' })
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const cookies = request.cookies as Record<string, unknown> | undefined;
    await this.auth.revoke(cookies?.[cookieName(this.production)]);
    response.clearCookie(cookieName(this.production), cookieOptions(this.production));
  }

  @Get('me')
  @UseGuards(AuthGuard)
  @ApiCookieAuth()
  @ApiResponse({ status: 200, type: UserDto, description: 'Current user id, email, and name' })
  @ApiResponse({ status: 401, description: 'Missing, expired, or revoked session' })
  me(@Req() request: AuthRequest) {
    return request.user;
  }
}
