import { useState, useRef, forwardRef, useImperativeHandle } from 'react';
import { validateIPWithMessage, normalizeIP } from '@/utils/validation';
import { GlassPanel } from './glass/GlassPanel.js';

interface SearchSectionProps {
  onSearch: (ip: string) => void;
  isLoading: boolean;
  searchHistory?: string[];
}

export interface SearchSectionHandle {
  focus: () => void;
  clear: () => void;
  submit: () => void;
}

const EXAMPLE_IPS = [
  { label: '8.8.8.8', description: 'Google DNS' },
  { label: '1.1.1.1', description: 'Cloudflare DNS' },
  { label: '208.67.222.222', description: 'OpenDNS' },
];

/**
 * Shared glass-pill chip styling for example/history IPs (cribbed from the
 * FlagChip treatment in §4): lightweight `bg-glass/40` fill, mono uppercase
 * label, signal-tinted hover + visible focus ring. Color is never the only
 * signal — the IP text itself is the content.
 */
const CHIP_CLASSES =
  'inline-flex items-center rounded-pill border border-border bg-glass/40 px-3 py-2 ' +
  'font-mono text-xs tracking-[0.04em] text-text-muted transition-colors ' +
  'hover:border-signal/40 hover:text-signal ' +
  'focus:outline-none focus-visible:ring-2 focus-visible:ring-signal/60 ' +
  'disabled:cursor-not-allowed disabled:opacity-50';

export const SearchSection = forwardRef<SearchSectionHandle, SearchSectionProps>(
  function SearchSection({ onSearch, isLoading, searchHistory = [] }, ref) {
    const [ip, setIp] = useState('');
    const [error, setError] = useState('');
    const inputRef = useRef<HTMLInputElement>(null);

    const handleSubmit = (e?: React.FormEvent) => {
      if (e) e.preventDefault();
      setError('');

      const normalized = normalizeIP(ip);

      if (!normalized) {
        setError('Please enter an IP address');
        return;
      }

      const validation = validateIPWithMessage(normalized);
      if (!validation.valid) {
        setError(validation.error || 'Invalid IP address');
        return;
      }

      onSearch(normalized);
    };

    useImperativeHandle(ref, () => ({
      focus: () => {
        inputRef.current?.focus();
      },
      clear: () => {
        setIp('');
        setError('');
        inputRef.current?.blur();
      },
      submit: () => {
        handleSubmit();
      },
    }));

    const handleExampleClick = (exampleIp: string) => {
      setIp(exampleIp);
      setError('');

      const normalized = normalizeIP(exampleIp);
      const validation = validateIPWithMessage(normalized);

      if (!validation.valid) {
        setError(validation.error || 'Invalid IP address');
        return;
      }

      onSearch(normalized);
    };

    return (
      <section className="container mx-auto px-4 py-8">
        <div className="mx-auto max-w-2xl">
          <GlassPanel accent="signal" ambient className="p-6">
            <p className="section-heading mb-1">IP Lookup</p>
            <h2 className="mb-4 font-display text-xl font-semibold tracking-[0.02em] text-text mt-1">
              Lookup IP Address
            </h2>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <div className="relative">
                  <input
                    ref={inputRef}
                    type="text"
                    value={ip}
                    onChange={(e) => setIp(e.target.value)}
                    placeholder="Enter IPv4 or IPv6 address (e.g., 8.8.8.8)"
                    className={`w-full rounded-input border border-border bg-glass/40 px-4 py-2.5 font-mono text-sm text-text placeholder-text-muted transition-colors focus:border-signal/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-signal/60 disabled:cursor-not-allowed disabled:opacity-60 ${
                      ip ? 'pr-10' : ''
                    }`}
                    disabled={isLoading}
                    aria-label="IP address input"
                    autoComplete="off"
                    spellCheck="false"
                  />
                  {ip && (
                    <button
                      type="button"
                      onClick={() => setIp('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-text-muted transition-colors hover:text-text focus:outline-none focus-visible:ring-2 focus-visible:ring-signal/60"
                      disabled={isLoading}
                      aria-label="Clear input"
                    >
                      <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M6 18L18 6M6 6l12 12"
                        />
                      </svg>
                    </button>
                  )}
                </div>
                {error && (
                  <div className="mt-2 flex items-center space-x-2 font-mono text-sm text-alert">
                    <svg
                      className="h-4 w-4 flex-shrink-0"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                      />
                    </svg>
                    <span>{error}</span>
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full rounded-input border border-signal/40 bg-signal/15 px-4 py-2.5 font-display text-sm font-semibold uppercase tracking-[0.08em] text-signal transition-colors hover:bg-signal/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-signal/60 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isLoading ? (
                  <span className="flex items-center justify-center">
                    <svg
                      className="-ml-1 mr-3 h-5 w-5 animate-spin-slow text-signal"
                      xmlns="http://www.w3.org/2000/svg"
                      fill="none"
                      viewBox="0 0 24 24"
                    >
                      <circle
                        className="opacity-25"
                        cx="12"
                        cy="12"
                        r="10"
                        stroke="currentColor"
                        strokeWidth="4"
                      />
                      <path
                        className="opacity-75"
                        fill="currentColor"
                        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                      />
                    </svg>
                    Searching...
                  </span>
                ) : (
                  'Lookup IP'
                )}
              </button>
            </form>

            <div className="mt-6">
              <p className="mb-3 font-mono text-xs uppercase tracking-[0.08em] text-text-muted">
                Quick Examples
              </p>
              <div className="flex flex-wrap gap-2">
                {EXAMPLE_IPS.map((example) => (
                  <button
                    key={example.label}
                    onClick={() => handleExampleClick(example.label)}
                    disabled={isLoading}
                    className={CHIP_CLASSES}
                    title={example.description}
                  >
                    {example.label}
                  </button>
                ))}
              </div>
            </div>

            {searchHistory.length > 0 && (
              <div className="mt-6">
                <p className="mb-3 font-mono text-xs uppercase tracking-[0.08em] text-text-muted">
                  Recent Searches
                </p>
                <div className="flex flex-wrap gap-2">
                  {searchHistory.slice(0, 5).map((historyIp, index) => (
                    <button
                      key={`${historyIp}-${index}`}
                      onClick={() => handleExampleClick(historyIp)}
                      disabled={isLoading}
                      className={CHIP_CLASSES}
                    >
                      {historyIp}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </GlassPanel>
        </div>
      </section>
    );
  }
);
