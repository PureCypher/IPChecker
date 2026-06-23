import { describe, it, expect, vi, beforeEach } from 'vitest';
import { WhoisService } from '../whois-service.js';

vi.mock('whois-json', () => ({
  default: vi.fn(),
}));

vi.mock('../../config/logger.js', () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

const mockCallWithPrompt = vi.fn();
vi.mock('../llm-analysis.js', () => ({
  LLMAnalysisService: vi.fn(function (this: { callWithPrompt: typeof mockCallWithPrompt }) {
    this.callWithPrompt = mockCallWithPrompt;
  }),
}));

describe('WhoisService', () => {
  let service: WhoisService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new WhoisService();
  });

  describe('normalizeTarget', () => {
    it('should lowercase and strip www prefix', () => {
      expect(service.normalizeTarget('WWW.Example.COM')).toBe('example.com');
    });

    it('should trim whitespace', () => {
      expect(service.normalizeTarget('  example.com  ')).toBe('example.com');
    });

    it('should lowercase without www prefix', () => {
      expect(service.normalizeTarget('Example.COM')).toBe('example.com');
    });
  });

  describe('validateTarget', () => {
    it('should reject inputs longer than 253 characters', () => {
      const longInput = 'a'.repeat(250) + '.com';
      expect(() => service.validateTarget(longInput)).toThrow();
    });

    it('should reject inputs with shell metacharacters', () => {
      expect(() => service.validateTarget('example.com; rm -rf /')).toThrow();
      expect(() => service.validateTarget('example.com | cat')).toThrow();
      expect(() => service.validateTarget('$(whoami).evil.com')).toThrow();
    });

    it('should accept valid IPv4 addresses', () => {
      expect(() => service.validateTarget('8.8.8.8')).not.toThrow();
    });

    it('should accept valid IPv6 addresses', () => {
      expect(() => service.validateTarget('2001:4860:4860::8888')).not.toThrow();
    });

    it('should accept valid domain names', () => {
      expect(() => service.validateTarget('example.com')).not.toThrow();
      expect(() => service.validateTarget('sub.domain.co.uk')).not.toThrow();
    });

    it('should reject empty string', () => {
      expect(() => service.validateTarget('')).toThrow();
    });

    it('should reject plain hostname without TLD', () => {
      expect(() => service.validateTarget('localhost')).toThrow();
    });
  });

  describe('fetchWhois', () => {
    it('should return parsed WHOIS data on success', async () => {
      const whoisJson = (await import('whois-json')).default;
      (whoisJson as ReturnType<typeof vi.fn>).mockResolvedValue({
        domainName: 'example.com',
        registrar: 'Example Registrar',
        creationDate: '2020-01-01',
      });

      const result = await service.fetchWhois('example.com');

      expect(result.target).toBe('example.com');
      expect(result.whoisData).toHaveProperty('domainName');
      expect(result.rawWhois).toBeTruthy();
    });

    it('should return whoisError when lookup fails', async () => {
      const whoisJson = (await import('whois-json')).default;
      (whoisJson as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('WHOIS timeout'));

      const result = await service.fetchWhois('nonexistent.invalid');

      expect(result.whoisData).toBeNull();
      expect(result.whoisError).toContain('WHOIS timeout');
    });

    it('should normalize the target before lookup', async () => {
      const whoisJson = (await import('whois-json')).default;
      (whoisJson as ReturnType<typeof vi.fn>).mockResolvedValue({ domainName: 'example.com' });

      const result = await service.fetchWhois('WWW.Example.COM');

      expect(result.target).toBe('example.com');
      expect(whoisJson).toHaveBeenCalledWith('example.com');
    });

    it('should handle array result from whois-json', async () => {
      const whoisJson = (await import('whois-json')).default;
      (whoisJson as ReturnType<typeof vi.fn>).mockResolvedValue([
        { domainName: 'example.com', registrar: 'Test Registrar' },
      ]);

      const result = await service.fetchWhois('example.com');

      expect(result.whoisData).toHaveProperty('domainName', 'example.com');
    });

    it('should include a fetchedAt timestamp', async () => {
      const whoisJson = (await import('whois-json')).default;
      (whoisJson as ReturnType<typeof vi.fn>).mockResolvedValue({ domainName: 'example.com' });

      const result = await service.fetchWhois('example.com');

      expect(result.fetchedAt).toBeTruthy();
      expect(new Date(result.fetchedAt).getTime()).toBeGreaterThan(0);
    });

    it('should build rawWhois string from parsed data', async () => {
      const whoisJson = (await import('whois-json')).default;
      (whoisJson as ReturnType<typeof vi.fn>).mockResolvedValue({
        domainName: 'example.com',
        registrar: 'Example Registrar',
      });

      const result = await service.fetchWhois('example.com');

      expect(result.rawWhois).toContain('domainName: example.com');
      expect(result.rawWhois).toContain('registrar: Example Registrar');
    });
  });

  describe('analyseWithLlm', () => {
    it('should return null when whoisData is null', async () => {
      const result = await service.analyseWithLlm({
        target: '8.8.8.8',
        whoisData: null,
        rawWhois: '',
        fetchedAt: new Date().toISOString(),
      });
      expect(result).toBeNull();
    });

    it('should parse valid LLM response', async () => {
      mockCallWithPrompt.mockResolvedValue(
        JSON.stringify({
          summary: 'Google DNS resolver',
          registrationFlags: [],
          ownershipContext: 'Google LLC',
          socRelevance: 'No notable signals.',
          confidence: 'high',
        })
      );

      const result = await service.analyseWithLlm({
        target: '8.8.8.8',
        whoisData: { netName: 'GOOGLE' },
        rawWhois: 'NetName: GOOGLE',
        fetchedAt: new Date().toISOString(),
      });

      expect(result).not.toBeNull();
      expect(result!.summary).toBe('Google DNS resolver');
      expect(result!.confidence).toBe('high');
    });

    it('should return fallback on invalid JSON', async () => {
      mockCallWithPrompt.mockResolvedValue('not valid json');

      const result = await service.analyseWithLlm({
        target: '8.8.8.8',
        whoisData: { netName: 'GOOGLE' },
        rawWhois: 'NetName: GOOGLE',
        fetchedAt: new Date().toISOString(),
      });

      expect(result).not.toBeNull();
      expect(result!.confidence).toBe('low');
    });

    it('should return null when LLM returns null', async () => {
      mockCallWithPrompt.mockResolvedValue(null);

      const result = await service.analyseWithLlm({
        target: '8.8.8.8',
        whoisData: { netName: 'GOOGLE' },
        rawWhois: 'NetName: GOOGLE',
        fetchedAt: new Date().toISOString(),
      });

      expect(result).toBeNull();
    });

    it('should return null when LLM throws', async () => {
      mockCallWithPrompt.mockRejectedValue(new Error('LLM unavailable'));

      const result = await service.analyseWithLlm({
        target: '8.8.8.8',
        whoisData: { netName: 'GOOGLE' },
        rawWhois: 'NetName: GOOGLE',
        fetchedAt: new Date().toISOString(),
      });

      expect(result).toBeNull();
    });

    it('should set analysedAt timestamp on successful parse', async () => {
      mockCallWithPrompt.mockResolvedValue(
        JSON.stringify({
          summary: 'Test summary',
          registrationFlags: ['flag1'],
          ownershipContext: 'Test Corp',
          socRelevance: 'Relevant.',
          confidence: 'medium',
        })
      );

      const result = await service.analyseWithLlm({
        target: 'example.com',
        whoisData: { domainName: 'example.com' },
        rawWhois: 'domainName: example.com',
        fetchedAt: new Date().toISOString(),
      });

      expect(result).not.toBeNull();
      expect(result!.analysedAt).toBeTruthy();
      expect(new Date(result!.analysedAt).getTime()).toBeGreaterThan(0);
    });

    it('should default confidence to low for invalid confidence values', async () => {
      mockCallWithPrompt.mockResolvedValue(
        JSON.stringify({
          summary: 'Test',
          registrationFlags: [],
          ownershipContext: 'Unknown',
          socRelevance: 'None.',
          confidence: 'very-high',
        })
      );

      const result = await service.analyseWithLlm({
        target: 'example.com',
        whoisData: { domainName: 'example.com' },
        rawWhois: 'domainName: example.com',
        fetchedAt: new Date().toISOString(),
      });

      expect(result!.confidence).toBe('low');
    });
  });
});
