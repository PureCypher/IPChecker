import whoisJson from 'whois-json';
import type { WhoisLlmAnalysis } from '@ipintel/shared';
import { LLMAnalysisService } from './llm-analysis.js';
import { logger } from '../config/logger.js';

// ═════════════════════════════════════════════════════
// Types
// ═════════════════════════════════════════════════════

export interface WhoisFetchResult {
  target: string;
  whoisData: Record<string, string | string[]> | null;
  rawWhois: string;
  fetchedAt: string;
  whoisError?: string;
}

// ═════════════════════════════════════════════════════
// Validation Constants
// ═════════════════════════════════════════════════════

const SHELL_METACHAR_PATTERN = /[;&|`$(){}[\]<>!#~*?\\]/;
const MAX_TARGET_LENGTH = 253;
const IPV4_PATTERN = /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;
const IPV6_PATTERN = /^[0-9a-fA-F:]+$/;
const DOMAIN_PATTERN =
  /^[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?)*\.[a-zA-Z]{2,}$/;

// ═════════════════════════════════════════════════════
// LLM Prompt
// ═════════════════════════════════════════════════════

const WHOIS_SYSTEM_PROMPT = `You are a SOC analyst assistant specialising in WHOIS data interpretation.
Analyse the WHOIS record below and return a JSON object with exactly these fields:
- summary: A 2-3 sentence plain-English summary of the registration details.
- registrationFlags: An array of strings, each describing an anomaly or suspicious signal (e.g. "Registered < 30 days ago", "Privacy-protected registration", "Registrant country mismatch with hosting ASN", "Recently transferred"). Empty array if none.
- ownershipContext: Who or what appears to own this resource - organisation name, type of entity, or "Unknown / Privacy Protected".
- socRelevance: One sentence on why this matters for a security investigation - or "No notable signals identified."
- confidence: "high" if the WHOIS data is rich and complete, "medium" if partial, "low" if heavily redacted or unavailable.

Return ONLY valid JSON. No preamble, no markdown, no backticks.`;

// ═════════════════════════════════════════════════════
// Service
// ═════════════════════════════════════════════════════

export class WhoisService {
  private readonly llmService: LLMAnalysisService;

  constructor(llmService?: LLMAnalysisService) {
    this.llmService = llmService ?? new LLMAnalysisService();
  }

  validateTarget(target: string): void {
    if (!target || typeof target !== 'string') {
      throw new WhoisValidationError('Target is required');
    }

    const trimmed = target.trim();

    if (trimmed.length > MAX_TARGET_LENGTH) {
      throw new WhoisValidationError(
        `Target exceeds maximum length of ${MAX_TARGET_LENGTH} characters`
      );
    }

    if (SHELL_METACHAR_PATTERN.test(trimmed)) {
      throw new WhoisValidationError('Target contains invalid characters');
    }

    const normalized = this.normalizeTarget(trimmed);
    const isIpv4 = IPV4_PATTERN.test(normalized);
    const isIpv6 = normalized.includes(':') && IPV6_PATTERN.test(normalized);
    const isDomain = DOMAIN_PATTERN.test(normalized);

    if (!isIpv4 && !isIpv6 && !isDomain) {
      throw new WhoisValidationError(
        'Target must be a valid IPv4 address, IPv6 address, or domain name'
      );
    }
  }

  normalizeTarget(target: string): string {
    return target.trim().toLowerCase().replace(/^www\./, '');
  }

  async fetchWhois(target: string): Promise<WhoisFetchResult> {
    const normalized = this.normalizeTarget(target);

    try {
      const result = await whoisJson(normalized);

      const whoisData: Record<string, string | string[]> = Array.isArray(result)
        ? ((result[0] ?? {}) as Record<string, string | string[]>)
        : ((result ?? {}) as Record<string, string | string[]>);

      const rawWhois = Object.entries(whoisData)
        .map(([key, value]) => {
          const displayValue = Array.isArray(value) ? value.join(', ') : String(value);
          return `${key}: ${displayValue}`;
        })
        .join('\n');

      return {
        target: normalized,
        whoisData,
        rawWhois,
        fetchedAt: new Date().toISOString(),
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown WHOIS error';
      logger.warn({ target: normalized }, 'WHOIS lookup failed');

      return {
        target: normalized,
        whoisData: null,
        rawWhois: '',
        fetchedAt: new Date().toISOString(),
        whoisError: message,
      };
    }
  }

  async analyseWithLlm(whoisResult: WhoisFetchResult): Promise<WhoisLlmAnalysis | null> {
    if (!whoisResult.whoisData) {
      return null;
    }

    try {
      const whoisDataStr = JSON.stringify(whoisResult.whoisData, null, 2);
      const userMessage = `WHOIS data for ${whoisResult.target}:\n${whoisDataStr}\n\nRaw WHOIS:\n${whoisResult.rawWhois.slice(0, 2000)}`;

      const responseText = await this.llmService.callWithPrompt(WHOIS_SYSTEM_PROMPT, userMessage);

      if (!responseText) {
        return null;
      }

      return this.parseLlmResponse(responseText);
    } catch (error) {
      logger.warn({ error, target: whoisResult.target }, 'WHOIS LLM analysis failed');
      return null;
    }
  }

  private parseLlmResponse(responseText: string): WhoisLlmAnalysis {
    try {
      const parsed = JSON.parse(responseText);

      return {
        summary: String(parsed.summary ?? 'Analysis unavailable'),
        registrationFlags: Array.isArray(parsed.registrationFlags)
          ? parsed.registrationFlags.map(String)
          : [],
        ownershipContext: String(parsed.ownershipContext ?? 'Unknown'),
        socRelevance: String(parsed.socRelevance ?? 'No notable signals identified.'),
        confidence: ['high', 'medium', 'low'].includes(parsed.confidence)
          ? parsed.confidence
          : 'low',
        analysedAt: new Date().toISOString(),
      };
    } catch {
      return {
        summary: responseText.slice(0, 500),
        registrationFlags: [],
        ownershipContext: 'Unknown',
        socRelevance: 'LLM response could not be parsed.',
        confidence: 'low',
        analysedAt: new Date().toISOString(),
      };
    }
  }
}

export class WhoisValidationError extends Error {
  public readonly code = 'WHOIS_INVALID_TARGET';

  constructor(message: string) {
    super(message);
    this.name = 'WhoisValidationError';
  }
}
