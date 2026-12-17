import { BadRequestException, type PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';

export class InputPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}
  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      const errors: Record<string, string[]> = Object.create(null);
      for (const issue of result.error.issues) {
        const key = issue.path.join('.') || 'form';
        (errors[key] ??= []).push(
          issue.code === 'unrecognized_keys' ? 'Unexpected input fields.' : issue.message,
        );
      }
      throw new BadRequestException({ message: 'Please check the submitted fields.', errors });
    }
    return result.data;
  }
}
