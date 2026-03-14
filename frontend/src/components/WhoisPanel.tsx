import { useState } from 'react';
import type { WhoisLlmAnalysis } from '@ipintel/shared';
import { useWhoisLookup } from '../hooks/useWhoisLookup';

function WhoisSearchBar({
  onSearch,
  isLoading,
}: {
  onSearch: (target: string) => void;
  isLoading: boolean;
}) {
  const [input, setInput] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (trimmed) {
      onSearch(trimmed);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex space-x-3">
      <input
        type="text"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        placeholder="Enter IP address or domain (e.g. 8.8.8.8, github.com)"
        className="flex-1 px-4 py-3 bg-dark-surface border border-dark-border rounded-lg text-dark-text-primary placeholder-dark-text-muted focus:outline-none focus:border-dark-accent-blue focus:ring-1 focus:ring-dark-accent-blue"
        aria-label="WHOIS lookup target"
        disabled={isLoading}
      />
      <button
        type="submit"
        disabled={isLoading || !input.trim()}
        className="px-6 py-3 bg-dark-accent-blue text-white rounded-lg font-medium hover:bg-dark-accent-blue/80 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        aria-label="Perform WHOIS lookup"
      >
        {isLoading ? (
          <span className="flex items-center space-x-2">
            <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
            </svg>
            <span>Looking up...</span>
          </span>
        ) : (
          'WHOIS Lookup'
        )}
      </button>
    </form>
  );
}

function CacheIndicator({ cached, cachedAt }: { cached: boolean; cachedAt: string | null }) {
  if (cached) {
    return (
      <span
        className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-dark-accent-green/20 text-dark-accent-green"
        title={cachedAt ? `Cached at: ${new Date(cachedAt).toLocaleString()}` : undefined}
      >
        Cached
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-dark-surface text-dark-text-muted">
      Live
    </span>
  );
}

function ConfidenceBadge({ confidence }: { confidence: 'high' | 'medium' | 'low' }) {
  const styles = {
    high: 'bg-green-500/20 text-green-400 border-green-500/40',
    medium: 'bg-yellow-500/20 text-yellow-400 border-yellow-500/40',
    low: 'bg-red-500/20 text-red-400 border-red-500/40',
  };

  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-bold border ${styles[confidence]}`}>
      {confidence.toUpperCase()}
    </span>
  );
}

function WhoisDataTable({ data }: { data: Record<string, string | string[]> }) {
  const importantKeys = [
    'registrar', 'registrarName', 'Registrar',
    'registrantOrganization', 'registrantName', 'OrgName', 'orgName',
    'creationDate', 'createdDate', 'RegDate',
    'expirationDate', 'registrarRegistrationExpirationDate', 'ExpiryDate',
    'updatedDate', 'Updated Date',
    'nameServer', 'Name Server',
    'domainStatus', 'Status',
    'registrantCountry', 'Country',
  ];

  const entries = Object.entries(data);
  const prioritized = entries.sort(([a], [b]) => {
    const aIdx = importantKeys.findIndex((k) => a.toLowerCase().includes(k.toLowerCase()));
    const bIdx = importantKeys.findIndex((k) => b.toLowerCase().includes(k.toLowerCase()));
    if (aIdx !== -1 && bIdx !== -1) return aIdx - bIdx;
    if (aIdx !== -1) return -1;
    if (bIdx !== -1) return 1;
    return 0;
  });

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" role="table" aria-label="WHOIS data">
        <tbody>
          {prioritized.map(([key, value]) => (
            <tr key={key} className="border-b border-dark-border last:border-b-0">
              <td className="py-2 pr-4 text-dark-text-secondary font-medium whitespace-nowrap align-top">
                {key}
              </td>
              <td className="py-2 text-dark-text-primary break-all">
                {Array.isArray(value) ? value.join(', ') : String(value)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function LlmAnalysisSection({ analysis }: { analysis: WhoisLlmAnalysis }) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center space-x-2">
          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-purple-500 to-blue-500 flex items-center justify-center">
            <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z"
              />
            </svg>
          </div>
          <div>
            <h5 className="text-sm font-semibold text-dark-text-primary">AI WHOIS Analysis</h5>
            <p className="text-xs text-dark-text-muted">AI-generated assessment</p>
          </div>
        </div>
        <ConfidenceBadge confidence={analysis.confidence} />
      </div>

      <p className="text-dark-text-primary leading-relaxed bg-dark-bg p-4 rounded-lg border border-dark-border">
        {analysis.summary}
      </p>

      <div>
        <h6 className="text-xs font-medium text-dark-text-secondary mb-2">Registration Flags</h6>
        {analysis.registrationFlags.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {analysis.registrationFlags.map((flag, idx) => (
              <span
                key={idx}
                className="inline-flex items-center px-3 py-1 rounded-md text-xs font-medium bg-yellow-500/15 text-yellow-300 border border-yellow-500/30"
              >
                <svg className="w-3 h-3 mr-1.5" fill="currentColor" viewBox="0 0 20 20">
                  <path
                    fillRule="evenodd"
                    d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z"
                    clipRule="evenodd"
                  />
                </svg>
                {flag}
              </span>
            ))}
          </div>
        ) : (
          <p className="text-sm text-dark-text-muted">No flags detected</p>
        )}
      </div>

      <div className="flex items-center space-x-2">
        <svg
          className="w-4 h-4 text-dark-text-secondary flex-shrink-0"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4"
          />
        </svg>
        <span className="text-sm text-dark-text-secondary">Owner:</span>
        <span className="text-sm text-dark-text-primary font-medium">{analysis.ownershipContext}</span>
      </div>

      <div className="flex items-start space-x-2">
        <svg
          className="w-4 h-4 text-dark-text-secondary flex-shrink-0 mt-0.5"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
          />
        </svg>
        <span className="text-sm text-dark-text-primary">{analysis.socRelevance}</span>
      </div>

      <p className="text-xs text-dark-text-muted">
        Analysed: {new Date(analysis.analysedAt).toLocaleString()}
      </p>
    </div>
  );
}

export function WhoisPanel() {
  const { result, isLoading, error, lookup, clear } = useWhoisLookup();
  const [showRawWhois, setShowRawWhois] = useState(false);

  return (
    <div className="space-y-6">
      <div className="card">
        <h3 className="text-lg font-semibold text-dark-text-primary mb-4">WHOIS Lookup</h3>
        <WhoisSearchBar onSearch={lookup} isLoading={isLoading} />
      </div>

      {isLoading && (
        <div className="card animate-pulse">
          <div className="h-4 bg-dark-surface rounded w-1/3 mb-4" />
          <div className="h-4 bg-dark-surface rounded w-2/3 mb-2" />
          <div className="h-4 bg-dark-surface rounded w-1/2" />
        </div>
      )}

      {error && (
        <div className="card border-dark-accent-red/50">
          <div className="flex items-start space-x-3">
            <svg
              className="w-5 h-5 text-dark-accent-red flex-shrink-0 mt-0.5"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
              />
            </svg>
            <div>
              <p className="text-dark-accent-red font-medium">Lookup Failed</p>
              <p className="text-dark-text-secondary text-sm mt-1">{error}</p>
            </div>
          </div>
          <button
            onClick={() => clear()}
            className="mt-3 text-sm text-dark-accent-blue hover:underline"
            aria-label="Dismiss error and retry"
          >
            Dismiss
          </button>
        </div>
      )}

      {result && !isLoading && (
        <div className="space-y-6 fade-in">
          <div className="card">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-xl font-bold text-dark-text-primary">{result.target}</h3>
              <CacheIndicator cached={result.cached} cachedAt={result.cachedAt} />
            </div>

            {result.whoisError && (
              <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-lg mb-4">
                <p className="text-sm text-red-400">WHOIS Error: {result.whoisError}</p>
              </div>
            )}

            {result.whoisData && Object.keys(result.whoisData).length > 0 && (
              <WhoisDataTable data={result.whoisData} />
            )}

            {result.rawWhois && (
              <div className="mt-4 pt-4 border-t border-dark-border">
                <button
                  onClick={() => setShowRawWhois(!showRawWhois)}
                  className="flex items-center space-x-2 text-sm text-dark-text-secondary hover:text-dark-text-primary transition-colors"
                  aria-expanded={showRawWhois}
                  aria-controls="raw-whois-content"
                >
                  <span>{showRawWhois ? '\u25BC' : '\u25B6'}</span>
                  <span>Raw WHOIS Data</span>
                </button>
                {showRawWhois && (
                  <pre
                    id="raw-whois-content"
                    className="mt-3 p-4 bg-dark-bg rounded-lg border border-dark-border text-xs text-dark-text-secondary font-mono overflow-x-auto max-h-96 overflow-y-auto scrollbar-thin"
                  >
                    {result.rawWhois}
                  </pre>
                )}
              </div>
            )}
          </div>

          {result.llmAnalysis && (
            <div className="card card-hover slide-up">
              <LlmAnalysisSection analysis={result.llmAnalysis} />
            </div>
          )}

          {result.llmError && !result.llmAnalysis && (
            <div className="card border-yellow-500/30">
              <p className="text-sm text-yellow-400">AI analysis unavailable: {result.llmError}</p>
            </div>
          )}
        </div>
      )}

      {!result && !isLoading && !error && (
        <div className="card text-center py-12">
          <svg
            className="w-12 h-12 text-dark-text-muted mx-auto mb-4"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={1.5}
              d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9"
            />
          </svg>
          <p className="text-dark-text-muted">
            Enter an IP address or domain name to look up WHOIS registration data
          </p>
        </div>
      )}
    </div>
  );
}
