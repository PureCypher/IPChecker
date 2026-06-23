import type { ZodSchema } from 'zod';

/**
 * Validates an unknown provider HTTP response body against a Zod schema.
 * Throws a descriptive Error on mismatch so the provider's normal fail-loud
 * path handles it consistently (circuit breaker, retry, etc.).
 *
 * Schemas should use `.passthrough()` so legitimate extra fields don't fail.
 */
export function parseProviderResponse<T>(
  schema: ZodSchema<T>,
  data: unknown,
  providerName: string
): T {
  const result = schema.safeParse(data);

  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    throw new Error(
      `${providerName} response validation failed: ${issues}`
    );
  }

  return result.data;
}
