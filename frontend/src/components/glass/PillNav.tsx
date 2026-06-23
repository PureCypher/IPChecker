import { useRef, type KeyboardEvent, type ReactNode } from 'react';

export interface PillNavTab {
  id: string;
  label: string;
  icon?: ReactNode;
}

interface PillNavProps {
  tabs: PillNavTab[];
  activeId: string;
  onChange: (id: string) => void;
  /** Accessible label for the tablist rail. */
  ariaLabel?: string;
  className?: string;
}

/**
 * PillNav — a single floating glass pill rail (Elevated Cyber-Glass §4).
 *
 * The active tab gets a signal underglow + scan-cyan icon tint and
 * `aria-current="page"`. Keyboard navigation uses a roving tabindex
 * (only the active tab is tabbable; Left/Right arrows move focus and
 * selection, Home/End jump to ends). Horizontally scrollable on narrow
 * widths. Color is never the only "active" signal — the active tab also
 * carries an aria-current flag and a brighter label + underglow bar.
 */
export function PillNav({
  tabs,
  activeId,
  onChange,
  ariaLabel = 'Primary navigation',
  className = '',
}: PillNavProps) {
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const focusTab = (id: string) => {
    tabRefs.current[id]?.focus();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (tabs.length === 0) return;

    let nextIndex: number | null = null;

    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        nextIndex = (index + 1) % tabs.length;
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        nextIndex = (index - 1 + tabs.length) % tabs.length;
        break;
      case 'Home':
        nextIndex = 0;
        break;
      case 'End':
        nextIndex = tabs.length - 1;
        break;
      default:
        return;
    }

    event.preventDefault();
    const nextTab = tabs[nextIndex];
    if (!nextTab) return;
    onChange(nextTab.id);
    focusTab(nextTab.id);
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      aria-orientation="horizontal"
      className={[
        'glass',
        'flex items-center gap-1 rounded-pill p-1.5',
        'overflow-x-auto scrollbar-thin',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {tabs.map((tab, index) => {
        const isActive = tab.id === activeId;

        return (
          <button
            key={tab.id}
            ref={(node) => {
              tabRefs.current[tab.id] = node;
            }}
            type="button"
            role="tab"
            aria-selected={isActive}
            aria-current={isActive ? 'page' : undefined}
            tabIndex={isActive ? 0 : -1}
            onClick={() => onChange(tab.id)}
            onKeyDown={(event) => handleKeyDown(event, index)}
            className={[
              'group relative flex shrink-0 items-center gap-2',
              'rounded-pill px-4 py-2',
              'font-display text-sm font-medium tracking-tight whitespace-nowrap',
              'transition-colors duration-150',
              'focus:outline-none focus-visible:ring-2 focus-visible:ring-signal focus-visible:ring-offset-2 focus-visible:ring-offset-void',
              isActive
                ? 'bg-signal/10 text-text'
                : 'text-text-muted hover:bg-glass/40 hover:text-text',
            ].join(' ')}
          >
            {tab.icon ? (
              <span
                aria-hidden="true"
                className={[
                  'flex items-center transition-colors duration-150',
                  isActive ? 'text-scan' : 'text-text-muted group-hover:text-text',
                ].join(' ')}
              >
                {tab.icon}
              </span>
            ) : null}
            <span>{tab.label}</span>

            {/* Signal underglow — secondary, non-color-only active signal */}
            <span
              aria-hidden="true"
              className={[
                'pointer-events-none absolute inset-x-2 bottom-0.5 h-px rounded-pill',
                'transition-opacity duration-150',
                isActive
                  ? 'bg-signal opacity-100 shadow-[0_0_12px_2px_rgb(var(--signal)/0.85)]'
                  : 'opacity-0',
              ].join(' ')}
            />
          </button>
        );
      })}
    </div>
  );
}
