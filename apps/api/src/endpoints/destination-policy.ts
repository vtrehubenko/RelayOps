import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Resolver } from 'node:dns/promises';
import { isIP } from 'node:net';
import * as ipaddr from 'ipaddr.js';
import { destinationUrlSchema } from '@relayops/shared';

@Injectable()
export class PublicDnsResolver {
  async addresses(hostname: string): Promise<string[]> {
    const resolver = new Resolver({ timeout: 2000, tries: 1 });
    const emptyIfMissing = (error: unknown): string[] => {
      if (
        error instanceof Error &&
        'code' in error &&
        ['ENODATA', 'ENOTFOUND'].includes(String(error.code))
      )
        return [];
      throw error;
    };
    const results = await Promise.all([
      resolver.resolve4(hostname).catch(emptyIfMissing),
      resolver.resolve6(hostname).catch(emptyIfMissing),
    ]);
    return results.flat();
  }
}

@Injectable()
export class DestinationPolicy {
  constructor(
    private readonly dns: PublicDnsResolver,
    private readonly config: ConfigService,
  ) {}
  async validate(value: string): Promise<string> {
    try {
      return (await this.resolve(value)).url.toString();
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error ? error.message : 'Invalid destination.',
      );
    }
  }
  async resolve(value: string): Promise<{ url: URL; address: string }> {
    const parsed = destinationUrlSchema.safeParse(value);
    if (!parsed.success)
      throw new DestinationPolicyError('INVALID_URL', 'Use a public HTTPS destination URL.');
    const url = new URL(parsed.data);
    const hosts = this.config.get<string[]>('DELIVERY_ALLOWED_HOSTS') ?? [];
    if (
      (hosts.length || this.config.get('NODE_ENV') === 'production') &&
      !hosts.includes(url.hostname)
    )
      throw new DestinationPolicyError('UNSAFE_ADDRESS', 'Destination host is not allowed.');
    const hostname = url.hostname.replace(/^\[|\]$/g, '');
    let addresses: string[];
    try {
      addresses = isIP(hostname) ? [hostname] : await this.dns.addresses(hostname);
    } catch {
      throw new DestinationPolicyError(
        'DNS_FAILURE',
        'Destination hostname could not be resolved.',
      );
    }
    if (
      !addresses.length ||
      addresses.some((address) => {
        if (!isIP(address) || address.includes('%')) return true;
        if (
          isIP(address) === 6 &&
          !ipaddr.IPv6.parse(address).match(ipaddr.IPv6.parse('2000::'), 3)
        )
          return true;
        // IPv4-mapped IPv6, transitional, local, multicast and reserved ranges are denied.
        return ipaddr.parse(address).range() !== 'unicast';
      })
    )
      throw new DestinationPolicyError(
        'UNSAFE_ADDRESS',
        'Destination must resolve exclusively to public IP addresses.',
      );
    return { url, address: addresses[0]! };
  }
}

export class DestinationPolicyError extends Error {
  constructor(
    public readonly code: 'INVALID_URL' | 'DNS_FAILURE' | 'UNSAFE_ADDRESS',
    message: string,
  ) {
    super(message);
  }
}
