import crypto from 'crypto';
import type { FastifyRequest, FastifyReply } from 'fastify';
import { config } from '../config/env.js';

/**
 * Timing-safe comparison of two strings.
 * Prevents timing side-channel attacks by ensuring the comparison
 * takes constant time regardless of where strings differ.
 */
export function timingSafeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf-8');
  const bufB = Buffer.from(b, 'utf-8');

  // If lengths differ, we still perform a constant-time comparison
  // against bufA itself to avoid leaking length information through timing.
  if (bufA.length !== bufB.length) {
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }

  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Fastify preHandler hook that validates the X-Admin-Key header.
 *
 * Returns 403 when the header is missing, not a string, or does not
 * match config.adminApiKey (compared via constant-time comparison).
 */
export async function adminKeyPreHandler(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  const apiKey = request.headers['x-admin-key'];

  if (!apiKey || typeof apiKey !== 'string' || !timingSafeCompare(apiKey, config.adminApiKey)) {
    return reply.code(403).send({
      error: 'Forbidden',
      code: 'INVALID_ADMIN_KEY',
      message: 'Valid X-Admin-Key header required',
    });
  }
}
