import { useState } from 'react';
import { GlassPanel } from '../glass/GlassPanel.js';

interface WhoisSearchBarProps {
  onSearch: (target: string) => void;
  isLoading: boolean;
}

export function WhoisSearchBar({ onSearch, isLoading }: WhoisSearchBarProps) {
  const [input, setInput] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (trimmed) {
      onSearch(trimmed);
    }
  };

  return (
    <GlassPanel className="p-6 space-y-4">
      <div>
        <p className="section-heading">WHOIS</p>
        <h3 className="mt-1 font-display text-xl font-semibold text-text">WHOIS Lookup</h3>
      </div>
      <form onSubmit={handleSubmit} className="flex flex-col gap-3 sm:flex-row">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Enter IP address or domain (e.g. 8.8.8.8, github.com)"
          className="flex-1 rounded-input bg-void border border-border px-4 py-3 font-mono text-sm text-text placeholder-text-muted focus:outline-none focus-visible:border-scan/60 focus-visible:ring-2 focus-visible:ring-scan/30 transition-colors disabled:opacity-50"
          aria-label="WHOIS lookup target"
          disabled={isLoading}
        />
        <button
          type="submit"
          disabled={isLoading || !input.trim()}
          className="rounded-input px-6 py-3 font-mono text-sm font-semibold uppercase tracking-wider bg-signal/10 text-signal border border-signal/30 hover:bg-signal/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal/50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          aria-label="Perform WHOIS lookup"
        >
          {isLoading ? (
            <span className="flex items-center gap-2">
              <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg>
              <span>Looking up…</span>
            </span>
          ) : (
            'WHOIS Lookup'
          )}
        </button>
      </form>
    </GlassPanel>
  );
}
