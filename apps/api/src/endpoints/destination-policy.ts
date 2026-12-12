import { BadRequestException, Injectable } from '@nestjs/common';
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
  constructor(private readonly dns: PublicDnsResolver) {}
  async validate(value: string): Promise<string> {
    const parsed = destinationUrlSchema.safeParse(value);
    if (!parsed.success) throw new BadRequestException('Use a public HTTPS destination URL.');
    const url = new URL(parsed.data);
    const hostname = url.hostname.replace(/^\[|\]$/g, '');
    let addresses: string[];
    try {
      addresses = isIP(hostname) ? [hostname] : await this.dns.addresses(hostname);
    } catch {
      throw new BadRequestException('Destination hostname could not be resolved.');
    }
    if (
      !addresses.length ||
      addresses.some((address) => {
        if (!ipaddr.isValid(address)) return true;
        // IPv4-mapped IPv6, transitional, local, multicast and reserved ranges are denied.
        return ipaddr.parse(address).range() !== 'unicast';
      })
    )
      throw new BadRequestException('Destination must resolve exclusively to public IP addresses.');
    return url.toString();
  }
}
