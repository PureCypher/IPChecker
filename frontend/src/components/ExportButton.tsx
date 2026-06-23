import { useState, useRef, useEffect, useCallback } from 'react';
import { toast } from 'react-hot-toast';
import { jsPDF } from 'jspdf';
import type { CorrelatedIpRecord } from '@ipintel/shared';

interface ExportButtonProps {
  result: CorrelatedIpRecord;
}

type ExportFormat = 'json' | 'csv' | 'text' | 'pdf';

const MENU_ITEM_COUNT = 4;

export function ExportButton({ result }: ExportButtonProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [focusedIndex, setFocusedIndex] = useState<number>(-1);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuItemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // Close on outside click
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
        setFocusedIndex(-1);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Focus the first menu item when menu opens
  useEffect(() => {
    if (isOpen) {
      setFocusedIndex(0);
    }
  }, [isOpen]);

  // Move DOM focus to match focusedIndex
  useEffect(() => {
    if (isOpen && focusedIndex >= 0) {
      menuItemRefs.current[focusedIndex]?.focus();
    }
  }, [isOpen, focusedIndex]);

  const closeMenu = useCallback(() => {
    setIsOpen(false);
    setFocusedIndex(-1);
    triggerRef.current?.focus();
  }, []);

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setIsOpen(true);
    } else if (e.key === 'Escape') {
      setIsOpen(false);
      setFocusedIndex(-1);
    }
  };

  const handleMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeMenu();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setFocusedIndex(prev => (prev + 1) % MENU_ITEM_COUNT);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setFocusedIndex(prev => (prev - 1 + MENU_ITEM_COUNT) % MENU_ITEM_COUNT);
    }
  };

  const exportPdf = () => {
    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.getWidth();
    const margin = 20;
    const contentWidth = pageWidth - margin * 2;
    let y = 20;

    const addLine = (text: string, fontSize = 10, style: 'normal' | 'bold' = 'normal') => {
      doc.setFontSize(fontSize);
      doc.setFont('helvetica', style);
      const splitLines = doc.splitTextToSize(text, contentWidth);
      for (const line of splitLines as string[]) {
        if (y > 270) {
          doc.addPage();
          y = 20;
        }
        doc.text(line, margin, y);
        y += fontSize * 0.5 + 2;
      }
    };

    const addSectionHeader = (title: string) => {
      y += 4;
      if (y > 260) {
        doc.addPage();
        y = 20;
      }
      doc.setDrawColor(100, 100, 100);
      doc.line(margin, y, pageWidth - margin, y);
      y += 6;
      addLine(title, 12, 'bold');
      y += 2;
    };

    // Title
    doc.setFontSize(18);
    doc.setFont('helvetica', 'bold');
    doc.text('IP Intelligence Report', margin, y);
    y += 10;

    doc.setFontSize(14);
    doc.setFont('helvetica', 'normal');
    doc.text(result.ip, margin, y);
    y += 8;

    if (result.asn && result.org) {
      addLine(`${result.asn} - ${result.org}`, 10, 'normal');
    }
    y += 4;

    // Location Section
    addSectionHeader('Location');
    addLine(`Country:       ${result.location?.country || 'Unknown'}`);
    addLine(`Region:        ${result.location?.region || 'Unknown'}`);
    addLine(`City:          ${result.location?.city || 'Unknown'}`);
    addLine(
      `Coordinates:   ${result.location?.coordinates ? `${result.location.coordinates.lat}, ${result.location.coordinates.lon}` : 'Unknown'}`
    );
    addLine(`Timezone:      ${result.location?.timezone || 'Unknown'}`);

    // Flags Section
    addSectionHeader('Security Flags');
    addLine(`Proxy:         ${result.flags?.isProxy ? 'Yes' : 'No'}`);
    addLine(`VPN:           ${result.flags?.isVpn ? 'Yes' : 'No'}`);
    addLine(`Tor Exit Node: ${result.flags?.isTor ? 'Yes' : 'No'}`);
    addLine(`Hosting/DC:    ${result.flags?.isHosting ? 'Yes' : 'No'}`);
    if (result.flags?.isVpn && result.flags?.vpnProvider) {
      addLine(`VPN Provider:  ${result.flags.vpnProvider}`);
    }

    // Threat Assessment Section
    addSectionHeader('Threat Assessment');
    addLine(`Risk Level:    ${result.threat?.riskLevel?.toUpperCase() || 'Unknown'}`);
    addLine(
      `Abuse Score:   ${result.threat?.abuseScore !== undefined ? `${result.threat.abuseScore}/100` : 'N/A'}`
    );

    // AI Analysis if available
    if (result.metadata?.llmAnalysis) {
      const ai = result.metadata.llmAnalysis;
      addSectionHeader('AI Threat Analysis');
      addLine('Summary:', 10, 'bold');
      addLine(ai.summary);
      y += 2;
      addLine('Risk Assessment:', 10, 'bold');
      addLine(ai.riskAssessment);
      y += 2;
      if (ai.threatIndicators.length > 0) {
        addLine('Threat Indicators:', 10, 'bold');
        for (const indicator of ai.threatIndicators) {
          addLine(`  - ${indicator}`);
        }
        y += 2;
      }
      if (ai.recommendations.length > 0) {
        addLine('Recommendations:', 10, 'bold');
        ai.recommendations.forEach((rec, i) => {
          addLine(`  ${i + 1}. ${rec}`);
        });
        y += 2;
      }
      addLine(`Confidence: ${ai.confidence}%`);
      addLine(`Model: ${ai.modelUsed}`);
    }

    // Provider Results Section
    if (result.metadata?.providers && result.metadata.providers.length > 0) {
      addSectionHeader('Provider Results');
      addLine(
        `Providers: ${result.metadata?.providersSucceeded || 0}/${result.metadata?.providersQueried || 0} successful`
      );
      y += 2;
      for (const provider of result.metadata.providers) {
        addLine(
          `${provider.success ? '[OK]' : '[FAIL]'} ${provider.provider} (${provider.latencyMs}ms)${provider.error ? ` - ${provider.error}` : ''}`
        );
      }
    }

    // Footer
    y += 6;
    doc.setDrawColor(100, 100, 100);
    doc.line(margin, y, pageWidth - margin, y);
    y += 6;
    doc.setFontSize(8);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(120, 120, 120);
    doc.text(`Generated: ${new Date().toISOString()}`, margin, y);
    y += 4;
    doc.text('Generated by IP Intelligence Platform', margin, y);

    doc.save(`ip-report-${result.ip}-${Date.now()}.pdf`);
    toast.success('Exported as PDF');
    setIsOpen(false);
    setFocusedIndex(-1);
    triggerRef.current?.focus();
  };

  const exportData = (format: Exclude<ExportFormat, 'pdf'>) => {
    let content: string;
    let filename: string;
    let mimeType: string;

    switch (format) {
      case 'json':
        content = JSON.stringify(result, null, 2);
        filename = `ip-report-${result.ip}-${Date.now()}.json`;
        mimeType = 'application/json';
        break;

      case 'csv': {
        const headers = [
          'IP',
          'ASN',
          'Organization',
          'Country',
          'Region',
          'City',
          'Latitude',
          'Longitude',
          'Timezone',
          'Is Proxy',
          'Is VPN',
          'Is Tor',
          'Is Hosting',
          'Abuse Score',
          'Risk Level',
        ];
        const values = [
          result.ip,
          result.asn || '',
          result.org || '',
          result.location?.country || '',
          result.location?.region || '',
          result.location?.city || '',
          result.location?.coordinates?.lat?.toString() || '',
          result.location?.coordinates?.lon?.toString() || '',
          result.location?.timezone || '',
          result.flags?.isProxy ? 'Yes' : 'No',
          result.flags?.isVpn ? 'Yes' : 'No',
          result.flags?.isTor ? 'Yes' : 'No',
          result.flags?.isHosting ? 'Yes' : 'No',
          result.threat?.abuseScore?.toString() || '',
          result.threat?.riskLevel || '',
        ];
        content = [headers.join(','), values.map(v => `"${v}"`).join(',')].join('\n');
        filename = `ip-report-${result.ip}-${Date.now()}.csv`;
        mimeType = 'text/csv';
        break;
      }

      case 'text': {
        const lines = [
          '═══════════════════════════════════════════════════════════',
          '                   IP INTELLIGENCE REPORT                   ',
          '═══════════════════════════════════════════════════════════',
          '',
          `IP Address:     ${result.ip}`,
          `ASN:            ${result.asn || 'Unknown'}`,
          `Organization:   ${result.org || 'Unknown'}`,
          '',
          '─── Location ───────────────────────────────────────────────',
          `Country:        ${result.location?.country || 'Unknown'}`,
          `Region:         ${result.location?.region || 'Unknown'}`,
          `City:           ${result.location?.city || 'Unknown'}`,
          `Coordinates:    ${result.location?.coordinates ? `${result.location.coordinates.lat}, ${result.location.coordinates.lon}` : 'Unknown'}`,
          `Timezone:       ${result.location?.timezone || 'Unknown'}`,
          '',
          '─── Threat Intelligence ────────────────────────────────────',
          `Risk Level:     ${result.threat?.riskLevel?.toUpperCase() || 'Unknown'}`,
          `Abuse Score:    ${result.threat?.abuseScore !== undefined ? `${result.threat.abuseScore}/100` : 'N/A'}`,
          '',
          '─── Security Flags ─────────────────────────────────────────',
          `Proxy:          ${result.flags?.isProxy ? 'Yes' : 'No'}`,
          `VPN:            ${result.flags?.isVpn ? 'Yes' : 'No'}`,
          `Tor Exit Node:  ${result.flags?.isTor ? 'Yes' : 'No'}`,
          `Hosting/DC:     ${result.flags?.isHosting ? 'Yes' : 'No'}`,
          '',
        ];

        // Add AI analysis if available
        if (result.metadata?.llmAnalysis) {
          const ai = result.metadata.llmAnalysis;
          lines.push(
            '─── AI Threat Analysis ─────────────────────────────────────',
            '',
            'Summary:',
            ai.summary,
            '',
            'Risk Assessment:',
            ai.riskAssessment,
            '',
            'Threat Indicators:',
            ...ai.threatIndicators.map(t => `  • ${t}`),
            '',
            'Recommendations:',
            ...ai.recommendations.map((r, i) => `  ${i + 1}. ${r}`),
            '',
            `Analysis Confidence: ${ai.confidence}%`,
            `Model: ${ai.modelUsed}`,
            ''
          );
        }

        lines.push(
          '─── Metadata ───────────────────────────────────────────────',
          `Source:         ${result.metadata?.source || 'Unknown'}`,
          `Providers:      ${result.metadata?.providersSucceeded || 0}/${result.metadata?.providersQueried || 0} successful`,
          `Generated:      ${new Date().toISOString()}`,
          '',
          '═══════════════════════════════════════════════════════════',
          '              Generated by IP Intelligence Platform          ',
          '═══════════════════════════════════════════════════════════'
        );

        content = lines.join('\n');
        filename = `ip-report-${result.ip}-${Date.now()}.txt`;
        mimeType = 'text/plain';
        break;
      }
    }

    // Create and trigger download
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    toast.success(`Exported as ${format.toUpperCase()}`);
    setIsOpen(false);
    setFocusedIndex(-1);
    triggerRef.current?.focus();
  };

  return (
    <div className="relative" ref={dropdownRef}>
      <button
        ref={triggerRef}
        onClick={() => setIsOpen(prev => !prev)}
        onKeyDown={handleTriggerKeyDown}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        className="rounded-input border border-border bg-glass px-3 py-1.5 font-mono text-xs text-text-muted hover:text-text hover:border-scan/40 hover:bg-scan/5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-scan/50 flex items-center gap-2"
      >
        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
          />
        </svg>
        <span>Export</span>
        <svg
          className={`w-4 h-4 transition-transform ${isOpen ? 'rotate-180' : ''}`}
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {isOpen && (
        <div
          role="menu"
          aria-label="Export options"
          onKeyDown={handleMenuKeyDown}
          className="absolute right-0 mt-2 w-48 bg-glass border border-border rounded-panel shadow-xl z-50 overflow-hidden"
        >
          <button
            ref={el => {
              menuItemRefs.current[0] = el;
            }}
            role="menuitem"
            onClick={() => exportData('json')}
            tabIndex={focusedIndex === 0 ? 0 : -1}
            className="w-full px-4 py-3 text-left text-sm text-text hover:bg-signal/5 flex items-center space-x-3 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-signal"
          >
            <svg className="w-5 h-5 text-scan" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
              />
            </svg>
            <div>
              <div className="font-medium">JSON</div>
              <div className="text-xs text-text-muted">Full data export</div>
            </div>
          </button>

          <button
            ref={el => {
              menuItemRefs.current[1] = el;
            }}
            role="menuitem"
            onClick={() => exportData('csv')}
            tabIndex={focusedIndex === 1 ? 0 : -1}
            className="w-full px-4 py-3 text-left text-sm text-text hover:bg-signal/5 flex items-center space-x-3 transition-colors border-t border-border focus:outline-none focus-visible:ring-2 focus-visible:ring-signal"
          >
            <svg className="w-5 h-5 text-signal" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M3 10h18M3 14h18m-9-4v8m-7 0h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"
              />
            </svg>
            <div>
              <div className="font-medium">CSV</div>
              <div className="text-xs text-text-muted">Spreadsheet format</div>
            </div>
          </button>

          <button
            ref={el => {
              menuItemRefs.current[2] = el;
            }}
            role="menuitem"
            onClick={() => exportData('text')}
            tabIndex={focusedIndex === 2 ? 0 : -1}
            className="w-full px-4 py-3 text-left text-sm text-text hover:bg-signal/5 flex items-center space-x-3 transition-colors border-t border-border focus:outline-none focus-visible:ring-2 focus-visible:ring-signal"
          >
            <svg className="w-5 h-5 text-amber" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
              />
            </svg>
            <div>
              <div className="font-medium">Text Report</div>
              <div className="text-xs text-text-muted">Readable format</div>
            </div>
          </button>

          <button
            ref={el => {
              menuItemRefs.current[3] = el;
            }}
            role="menuitem"
            onClick={() => exportPdf()}
            tabIndex={focusedIndex === 3 ? 0 : -1}
            className="w-full px-4 py-3 text-left text-sm text-text hover:bg-signal/5 flex items-center space-x-3 transition-colors border-t border-border focus:outline-none focus-visible:ring-2 focus-visible:ring-signal"
          >
            <svg className="w-5 h-5 text-alert" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z"
              />
            </svg>
            <div>
              <div className="font-medium">PDF</div>
              <div className="text-xs text-text-muted">Printable report</div>
            </div>
          </button>
        </div>
      )}
    </div>
  );
}
