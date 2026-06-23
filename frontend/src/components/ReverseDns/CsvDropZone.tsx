import { useState, useRef, useCallback } from 'react';
import { extractIpsFromFile, type CsvParseResult, type CsvParseError } from '../../utils/csv-ip-extractor';
import { GlassPanel } from '../glass/GlassPanel.js';

interface CsvDropZoneProps {
  onIpsExtracted: (ips: string[], fileName: string, count: number) => void;
  disabled?: boolean;
}

function isParseError(result: CsvParseResult | CsvParseError): result is CsvParseError {
  return 'message' in result;
}

export function CsvDropZone({ onIpsExtracted, disabled = false }: CsvDropZoneProps) {
  const [isDragOver, setIsDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFile = useCallback(
    async (file: File) => {
      setError(null);
      setIsProcessing(true);

      try {
        const result = await extractIpsFromFile(file);

        if (isParseError(result)) {
          setError(result.message);
          return;
        }

        if (result.ips.length === 0) {
          setError('No IP addresses found in file.');
          return;
        }

        onIpsExtracted(result.ips, result.sourceFileName, result.ips.length);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to read file.');
      } finally {
        setIsProcessing(false);
      }
    },
    [onIpsExtracted]
  );

  const handleDragOver = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (!disabled) setIsDragOver(true);
    },
    [disabled]
  );

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragOver(false);

      if (disabled) return;

      const file = e.dataTransfer.files[0];
      if (file) handleFile(file);
    },
    [disabled, handleFile]
  );

  const handleClick = useCallback(() => {
    if (!disabled && fileInputRef.current) {
      fileInputRef.current.click();
    }
  }, [disabled]);

  const handleFileInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) handleFile(file);
      // Reset so the same file can be selected again
      if (fileInputRef.current) fileInputRef.current.value = '';
    },
    [handleFile]
  );

  return (
    <div className="space-y-2">
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-label="Upload CSV or text file with IP addresses"
        aria-disabled={disabled}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={handleClick}
        onKeyDown={(e) => {
          if (e.key === ' ') {
            e.preventDefault();
            handleClick();
          } else if (e.key === 'Enter') {
            handleClick();
          }
        }}
        className={[
          'relative flex flex-col items-center justify-center gap-2 py-6 px-4',
          'border-2 border-dashed rounded-panel cursor-pointer transition-colors',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal/60 focus-visible:ring-offset-2 focus-visible:ring-offset-void',
          disabled ? 'opacity-40 cursor-not-allowed pointer-events-none' : '',
          isDragOver
            ? 'border-scan/60 bg-scan/10 ring-2 ring-scan/20'
            : 'border-border bg-void hover:border-text-muted hover:bg-glass/30',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        {isProcessing ? (
          <svg
            className="animate-spin h-6 w-6 text-scan"
            aria-label="Processing file"
            viewBox="0 0 24 24"
            fill="none"
          >
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
          </svg>
        ) : (
          <svg
            className={`w-6 h-6 ${isDragOver ? 'text-scan' : 'text-text-muted'}`}
            aria-hidden="true"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={1.5}
              d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12"
            />
          </svg>
        )}

        <span className={`text-sm font-sans ${isDragOver ? 'text-scan' : 'text-text-muted'}`}>
          {isProcessing
            ? 'Processing file...'
            : isDragOver
              ? 'Drop file here'
              : 'Drop a CSV / TXT file or click to browse'}
        </span>
        <span className="text-xs font-mono text-text-muted/60">
          Supports .csv, .tsv, .txt — IP column auto-detected
        </span>

        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain"
          onChange={handleFileInputChange}
          className="hidden"
          aria-hidden="true"
        />
      </div>

      {error && (
        <GlassPanel accent="alert" className="px-3 py-2">
          <p className="text-xs font-mono text-alert flex items-center gap-1.5">
            <svg
              className="w-3.5 h-3.5 shrink-0"
              aria-hidden="true"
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
            <span role="alert">{error}</span>
          </p>
        </GlassPanel>
      )}
    </div>
  );
}
