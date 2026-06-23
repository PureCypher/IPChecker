import type { LLMAnalysis } from '@ipintel/shared';
import { AISection, AISurface } from './AISection.js';

interface AIThreatContextProps {
  analysis: LLMAnalysis;
}

const VULN_TINT: Record<string, string> = {
  critical: 'bg-alert/10 border-alert/30',
  high: 'bg-amber/10 border-amber/30',
  medium: 'bg-amber/10 border-amber/20',
};
const VULN_CHIP: Record<string, string> = {
  critical: 'bg-alert/30 text-alert',
  high: 'bg-amber/30 text-amber',
  medium: 'bg-amber/20 text-amber',
};

/**
 * AIThreatContext — enriched threat-intel cluster (sections 7-12):
 * Vulnerabilities, Temporal Trends, Malware Families, Threat Campaigns,
 * Infrastructure Fingerprint, Abuse Patterns. Each block is conditional.
 */
export function AIThreatContext({ analysis }: AIThreatContextProps) {
  return (
    <>
      {analysis.vulnerabilities && analysis.vulnerabilities.length > 0 && (
        <AISection
          title={`Known Vulnerabilities (${analysis.vulnerabilities.length})`}
          icon={
            <svg
              className="mr-1.5 h-4 w-4 text-alert"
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
          }
        >
          <div className="space-y-2">
            {analysis.vulnerabilities.map(
              (vuln, idx) =>
                vuln.cve && (
                  <div
                    key={idx}
                    className={`rounded-panel border p-3 backdrop-blur-sm ${VULN_TINT[vuln.severity ?? ''] ?? 'bg-scan/10 border-scan/30'}`}
                  >
                    <div className="flex items-center justify-between">
                      <a
                        href={`https://nvd.nist.gov/vuln/detail/${vuln.cve}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-sm font-mono text-sm font-bold hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal"
                      >
                        {vuln.cve}
                      </a>
                      {vuln.severity && (
                        <span
                          className={`rounded px-2 py-0.5 font-mono text-xs font-bold uppercase ${VULN_CHIP[vuln.severity] ?? 'bg-scan/30 text-scan'}`}
                        >
                          {vuln.severity}
                        </span>
                      )}
                    </div>
                    {vuln.description && (
                      <p className="mt-1 text-xs text-text-muted">{vuln.description}</p>
                    )}
                  </div>
                )
            )}
          </div>
        </AISection>
      )}

      {analysis.temporalTrends && analysis.temporalTrends.length > 0 && (
        <AISection title="Threat Activity Trends">
          <div className="space-y-2">
            {analysis.temporalTrends.map(
              (trend, idx) =>
                trend.period && (
                  <AISurface key={idx} className="flex items-center justify-between">
                    <div>
                      <span className="font-mono text-xs uppercase tracking-[0.06em] text-text-muted">
                        {trend.period.replace('_', ' ')}
                      </span>
                      <div className="mt-1 flex items-center gap-2 font-mono text-sm">
                        <span className="font-medium">Threat: {trend.threat ?? 0}/5</span>
                        <span className="font-medium">
                          Aggressiveness: {trend.aggressiveness ?? 0}/5
                        </span>
                      </div>
                    </div>
                    <div
                      className={`flex items-center gap-1 rounded px-2 py-1 ${
                        trend.trend === 'increasing'
                          ? 'bg-alert/20 text-alert'
                          : trend.trend === 'decreasing'
                            ? 'bg-signal/20 text-signal'
                            : 'bg-glass/20 text-text-muted'
                      }`}
                    >
                      {trend.trend === 'increasing' && (
                        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6"
                          />
                        </svg>
                      )}
                      {trend.trend === 'decreasing' && (
                        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M13 17h8m0 0V9m0 8l-8-8-4 4-6-6"
                          />
                        </svg>
                      )}
                      <span className="text-xs font-medium capitalize">
                        {trend.trend ?? 'stable'}
                      </span>
                    </div>
                  </AISurface>
                )
            )}
          </div>
        </AISection>
      )}

      {analysis.malwareFamilies && analysis.malwareFamilies.length > 0 && (
        <AISection
          title={`Malware Families (${analysis.malwareFamilies.length})`}
          icon={
            <svg
              className="mr-1.5 h-4 w-4 text-scan"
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
          }
        >
          <div className="flex flex-wrap gap-2">
            {analysis.malwareFamilies.map(
              (malware, idx) =>
                malware.name && (
                  <div
                    key={idx}
                    className="inline-flex items-center rounded-pill border border-scan/40 bg-scan/20 px-3 py-1.5 font-mono text-xs font-medium text-scan"
                  >
                    <span className="font-bold">{malware.name}</span>
                    {malware.source && <span className="ml-2 text-scan/75">({malware.source})</span>}
                    {malware.confidence === 'confirmed' && (
                      <svg
                        className="ml-1.5 h-3 w-3 text-scan"
                        fill="currentColor"
                        viewBox="0 0 20 20"
                      >
                        <path
                          fillRule="evenodd"
                          d="M6.267 3.455a3.066 3.066 0 001.745-.723 3.066 3.066 0 013.976 0 3.066 3.066 0 001.745.723 3.066 3.066 0 012.812 2.812c.051.643.304 1.254.723 1.745a3.066 3.066 0 010 3.976 3.066 3.066 0 00-.723 1.745 3.066 3.066 0 01-2.812 2.812 3.066 3.066 0 00-1.745.723 3.066 3.066 0 01-3.976 0 3.066 3.066 0 00-1.745-.723 3.066 3.066 0 01-2.812-2.812 3.066 3.066 0 00-.723-1.745 3.066 3.066 0 010-3.976 3.066 3.066 0 00.723-1.745 3.066 3.066 0 012.812-2.812zm7.44 5.252a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
                          clipRule="evenodd"
                        />
                      </svg>
                    )}
                  </div>
                )
            )}
          </div>
        </AISection>
      )}

      {analysis.threatCampaigns && analysis.threatCampaigns.length > 0 && (
        <AISection title="Associated Threat Campaigns">
          <div className="space-y-2">
            {analysis.threatCampaigns.map(
              (campaign, idx) =>
                campaign.pulseName && (
                  <div
                    key={idx}
                    className="rounded-panel border border-amber/30 bg-amber/10 p-3 backdrop-blur-sm"
                  >
                    <div className="text-sm font-medium text-amber">{campaign.pulseName}</div>
                    {campaign.description && (
                      <p className="mt-1 text-xs text-text-muted">{campaign.description}</p>
                    )}
                    {campaign.tags && campaign.tags.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {campaign.tags.map((tag, tagIdx) => (
                          <span
                            key={tagIdx}
                            className="rounded px-2 py-0.5 text-xs text-amber bg-amber/20"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )
            )}
          </div>
        </AISection>
      )}

      {analysis.infrastructure && Object.keys(analysis.infrastructure).length > 0 && (
        <AISection title="Infrastructure Fingerprint">
          <div className="space-y-2">
            {analysis.infrastructure.sslFingerprint && (
              <AISurface>
                <div className="mb-1 font-mono text-xs font-medium uppercase tracking-[0.06em] text-text-muted">
                  SSL Certificate
                </div>
                <div className="space-y-1 font-mono text-xs">
                  {analysis.infrastructure.sslFingerprint.issuer && (
                    <div>Issuer: {analysis.infrastructure.sslFingerprint.issuer}</div>
                  )}
                  {analysis.infrastructure.sslFingerprint.subject && (
                    <div>Subject: {analysis.infrastructure.sslFingerprint.subject}</div>
                  )}
                  {analysis.infrastructure.sslFingerprint.validity && (
                    <div>Validity: {analysis.infrastructure.sslFingerprint.validity}</div>
                  )}
                </div>
              </AISurface>
            )}
            {analysis.infrastructure.httpFingerprint && (
              <AISurface>
                <div className="mb-1 font-mono text-xs font-medium uppercase tracking-[0.06em] text-text-muted">
                  HTTP Service
                </div>
                <div className="space-y-1 font-mono text-xs">
                  {analysis.infrastructure.httpFingerprint.server && (
                    <div>Server: {analysis.infrastructure.httpFingerprint.server}</div>
                  )}
                  {analysis.infrastructure.httpFingerprint.title && (
                    <div>Title: {analysis.infrastructure.httpFingerprint.title}</div>
                  )}
                  {analysis.infrastructure.httpFingerprint.statusCode !== undefined && (
                    <div>Status: {analysis.infrastructure.httpFingerprint.statusCode}</div>
                  )}
                </div>
              </AISurface>
            )}
          </div>
        </AISection>
      )}

      {analysis.abusePatterns &&
        (analysis.abusePatterns.velocity || analysis.abusePatterns.connectionType) && (
          <AISection title="Abuse Activity Patterns">
            <AISurface>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {analysis.abusePatterns.velocity && (
                  <div>
                    <div className="text-xs text-text-muted">Abuse Velocity</div>
                    <div
                      className={`font-mono text-sm font-bold ${
                        analysis.abusePatterns.velocity === 'high'
                          ? 'text-alert'
                          : analysis.abusePatterns.velocity === 'medium'
                            ? 'text-amber'
                            : 'text-signal'
                      }`}
                    >
                      {analysis.abusePatterns.velocity.toUpperCase()}
                    </div>
                  </div>
                )}
                {analysis.abusePatterns.abuseTrend && (
                  <div>
                    <div className="text-xs text-text-muted">Trend</div>
                    <div
                      className={`font-mono text-sm font-bold ${
                        analysis.abusePatterns.abuseTrend === 'escalating'
                          ? 'text-alert'
                          : analysis.abusePatterns.abuseTrend === 'declining'
                            ? 'text-signal'
                            : 'text-text-muted'
                      }`}
                    >
                      {analysis.abusePatterns.abuseTrend.toUpperCase()}
                    </div>
                  </div>
                )}
                {analysis.abusePatterns.connectionType && (
                  <div className="col-span-2">
                    <div className="text-xs text-text-muted">Connection Type</div>
                    <div className="text-sm font-medium text-text">
                      {analysis.abusePatterns.connectionType}
                    </div>
                  </div>
                )}
              </div>
            </AISurface>
          </AISection>
        )}
    </>
  );
}
