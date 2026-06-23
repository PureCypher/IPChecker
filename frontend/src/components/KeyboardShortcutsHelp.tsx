import { useEffect, useRef, useState } from 'react';

const isMac = typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/.test(navigator.userAgent);

const SHORTCUTS = [
  { keys: ['/'], description: 'Focus search' },
  { keys: ['Esc'], description: 'Clear search' },
  { keys: [isMac ? 'Cmd' : 'Ctrl', 'Enter'], description: 'Submit search' },
  { keys: ['1'], description: 'IP Lookup tab' },
  { keys: ['2'], description: 'Bulk Lookup tab' },
  { keys: ['3'], description: 'Compare tab' },
  { keys: ['4'], description: 'Dashboard tab' },
];

export function KeyboardShortcutsHelp() {
  const [isVisible, setIsVisible] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isVisible) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsVisible(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isVisible]);

  return (
    <div className="relative">
      <button
        onMouseEnter={() => setIsVisible(true)}
        onMouseLeave={() => setIsVisible(false)}
        onFocus={() => setIsVisible(true)}
        onBlur={() => setIsVisible(false)}
        onClick={() => setIsVisible((prev) => !prev)}
        aria-expanded={isVisible}
        aria-controls="kbd-shortcuts"
        className="w-8 h-8 flex items-center justify-center rounded-lg border border-border text-text-muted hover:text-text hover:border-text-muted transition-colors text-sm font-mono focus:outline-none focus-visible:ring-2 focus-visible:ring-signal"
        aria-label="Keyboard shortcuts"
        title="Keyboard shortcuts"
      >
        ?
      </button>

      {isVisible && (
        <div
          id="kbd-shortcuts"
          role="dialog"
          aria-label="Keyboard shortcuts"
          ref={popoverRef}
          className="absolute bottom-full right-0 mb-2 w-64 bg-glass border border-border rounded-panel shadow-xl z-50 p-4"
        >
          <h4 className="text-sm font-semibold text-text mb-3">Keyboard Shortcuts</h4>
          <div className="space-y-2">
            {SHORTCUTS.map((shortcut) => (
              <div
                key={shortcut.description}
                className="flex items-center justify-between text-sm"
              >
                <span className="text-text-muted">{shortcut.description}</span>
                <div className="flex items-center space-x-1">
                  {shortcut.keys.map((key, i) => (
                    <span key={i} className="flex items-center">
                      {i > 0 && <span className="text-text-muted mx-0.5">+</span>}
                      <kbd className="px-1.5 py-0.5 bg-void border border-border rounded text-xs font-mono text-text">
                        {key}
                      </kbd>
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
