import { Activity, BookOpen, Download, FileCode2 } from 'lucide-react';
import type { TriggerState } from '../engine/types';

export type AppTab = 'workbench' | 'codelab' | 'target';

interface HeaderBarProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  triggerState: TriggerState;
  onExportKev: () => void;
  completedCodelabCount: number;
  totalCodelabCount: number;
}

export function HeaderBar({
  activeTab,
  onSelectTab,
  triggerState,
  onExportKev,
  completedCodelabCount,
  totalCodelabCount
}: HeaderBarProps) {
  const triggerClass =
    triggerState === 'BANKRUPTCY'
      ? 'bankruptcy'
      : triggerState === 'CRITICAL_BORROW'
        ? 'borrow'
        : 'nominal';

  const triggerLabel =
    triggerState === 'BANKRUPTCY'
      ? 'APS bankruptcy'
      : triggerState === 'CRITICAL_BORROW'
        ? 'Critical borrow'
        : 'Trigger nominal';

  return (
    <header className="top-header">
      <div className="top-header-inner">
        <div className="brand-group">
          <div className="brand-mark" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
              <path
                d="M1.5 11.5H5L7 4.5L10 13.5L12.2 8.5H16.5"
                stroke="#FFFFFF"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <div className="brand-title-wrap">
            <h1 className="brand-name">QnxIrqBench</h1>
            <span className="brand-meta mono">QNX Neutrino 8.0</span>
          </div>
        </div>

        <nav className="nav-tabs" aria-label="Primary workbench views">
          <button
            type="button"
            className={`nav-tab ${activeTab === 'workbench' ? 'active' : ''}`}
            onClick={() => onSelectTab('workbench')}
            aria-current={activeTab === 'workbench' ? 'page' : undefined}
          >
            <Activity size={16} strokeWidth={1.5} className="tab-icon" />
            <span>Workbench</span>
            <span className="keycap mono">1</span>
          </button>

          <button
            type="button"
            className={`nav-tab ${activeTab === 'codelab' ? 'active' : ''}`}
            onClick={() => onSelectTab('codelab')}
            aria-current={activeTab === 'codelab' ? 'page' : undefined}
          >
            <BookOpen size={16} strokeWidth={1.5} className="tab-icon" />
            <span>
              Codelab ({completedCodelabCount}/{totalCodelabCount})
            </span>
            <span className="keycap mono">2</span>
          </button>

          <button
            type="button"
            className={`nav-tab ${activeTab === 'target' ? 'active' : ''}`}
            onClick={() => onSelectTab('target')}
            aria-current={activeTab === 'target' ? 'page' : undefined}
          >
            <FileCode2 size={16} strokeWidth={1.5} className="tab-icon" />
            <span>Target C11</span>
            <span className="keycap mono">3</span>
          </button>
        </nav>

        <div className="header-actions">
          <div className={`trigger-badge ${triggerClass}`} role="status" aria-live="polite">
            <span className="trigger-dot" />
            <span>{triggerLabel}</span>
          </div>
          <button type="button" className="btn-primary" onClick={onExportKev}>
            <Download size={16} strokeWidth={1.5} />
            <span>Export .kev</span>
          </button>
        </div>
      </div>
    </header>
  );
}
