import { useState } from 'react';
import { ArrowRight, Check, CheckCircle2, Copy, Terminal } from 'lucide-react';
import { CODELAB_MODULES } from '../engine/codelabData';
import type { ScenarioId } from '../engine/types';

interface CodelabViewProps {
  completedIds: string[];
  onCompleteModule: (moduleId: string) => void;
  onLoadPresetInWorkbench: (scenarioId: ScenarioId) => void;
}

export function CodelabView({
  completedIds,
  onCompleteModule,
  onLoadPresetInWorkbench
}: CodelabViewProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const mod = CODELAB_MODULES[activeIndex] ?? CODELAB_MODULES[0];
  const chosenOption = selectedAnswers[mod.id];
  const isAnswered = chosenOption !== undefined;
  const isCorrect = chosenOption === mod.quiz.correctIndex;
  const progressPct = Math.round((completedIds.length / CODELAB_MODULES.length) * 100);

  const handleCopy = (key: string, text: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(text);
    }
    setCopiedId(key);
    window.setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 1600);
  };

  const handleAnswer = (optionIdx: number) => {
    setSelectedAnswers((prev) => ({ ...prev, [mod.id]: optionIdx }));
    if (optionIdx === mod.quiz.correctIndex) {
      onCompleteModule(mod.id);
    }
  };

  return (
    <div className="codelab-layout">
      {/* Left Module Progress Rail */}
      <aside className="panel codelab-rail" aria-label="Codelab modules">
        <div>
          <h2 className="panel-title">QNX 8.0 RTOS Codelab</h2>
          <p className="panel-subtitle mono tabular">
            {completedIds.length} of {CODELAB_MODULES.length} modules verified ({progressPct}%)
          </p>
        </div>

        <div className="codelab-progress-track" aria-hidden="true">
          <div className="codelab-progress-fill" style={{ width: `${progressPct}%` }} />
        </div>

        <div className="module-nav-list">
          {CODELAB_MODULES.map((m, idx) => {
            const done = completedIds.includes(m.id);
            const active = idx === activeIndex;
            return (
              <button
                key={m.id}
                type="button"
                className={`module-nav-btn ${active ? 'active' : ''} ${done ? 'completed' : ''}`}
                onClick={() => setActiveIndex(idx)}
              >
                <span className="module-step-num mono tabular">
                  {done ? <Check size={13} strokeWidth={2} /> : m.index}
                </span>
                <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span style={{ fontSize: 13, fontWeight: active ? 600 : 500, lineHeight: 1.35 }}>
                    {m.title}
                  </span>
                  <span className="mono" style={{ fontSize: 11, color: '#64748B' }}>
                    {m.durationMin} min
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Main Module Workspace */}
      <article className="panel codelab-article" aria-label={mod.title}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
          <div>
            <div className="mono" style={{ fontSize: 12, color: '#0F766E', marginBottom: 4 }}>
              Module {mod.index} of {CODELAB_MODULES.length} · {mod.durationMin} min hands-on
            </div>
            <h2 style={{ margin: 0, fontSize: 22, fontWeight: 600, letterSpacing: '-0.02em' }}>
              {mod.title}
            </h2>
            <p style={{ margin: '6px 0 0', color: '#475569', maxWidth: 740 }}>{mod.summary}</p>
          </div>

          <button
            type="button"
            className="btn-primary"
            onClick={() => onLoadPresetInWorkbench(mod.workbenchPresetId)}
          >
            <span>Open in Workbench</span>
            <ArrowRight size={15} strokeWidth={1.5} />
          </button>
        </div>

        <div className="api-chip-row" aria-label="QNX APIs covered">
          {mod.qnxApiFocus.map((api) => (
            <span key={api} className="api-chip mono">
              {api}
            </span>
          ))}
        </div>

        {/* Technical Breakdown */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h3 className="section-label">Engineering walkthrough</h3>
          <p style={{ margin: 0, color: '#334155', fontWeight: 500 }}>{mod.objective}</p>
          <ul
            style={{
              margin: 0,
              paddingLeft: 18,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              color: '#334155'
            }}
          >
            {mod.technicalDeepDive.map((para, i) => (
              <li key={i}>{para}</li>
            ))}
          </ul>
        </div>

        {/* C11 Snippet */}
        <div className="code-block-card">
          <div className="code-block-head">
            <span className="mono">{mod.codeSnippetTitle}</span>
            <button
              type="button"
              className="btn-secondary"
              style={{ height: 26, padding: '0 8px', fontSize: 12 }}
              onClick={() => handleCopy(`code-${mod.id}`, mod.codeSnippet)}
            >
              {copiedId === `code-${mod.id}` ? (
                <>
                  <Check size={14} strokeWidth={1.5} />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy size={14} strokeWidth={1.5} />
                  <span>Copy C11</span>
                </>
              )}
            </button>
          </div>
          <pre className="code-pre mono">
            <code>{mod.codeSnippet}</code>
          </pre>
        </div>

        {/* Target Shell Command */}
        <div className="code-block-card">
          <div className="code-block-head">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Terminal size={14} strokeWidth={1.5} />
              <span>{mod.shellCommandTitle}</span>
            </span>
            <button
              type="button"
              className="btn-secondary"
              style={{ height: 26, padding: '0 8px', fontSize: 12 }}
              onClick={() => handleCopy(`cmd-${mod.id}`, mod.shellCommand)}
            >
              {copiedId === `cmd-${mod.id}` ? (
                <>
                  <Check size={14} strokeWidth={1.5} />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy size={14} strokeWidth={1.5} />
                  <span>Copy command</span>
                </>
              )}
            </button>
          </div>
          <pre className="code-pre mono" style={{ backgroundColor: '#FFFFFF' }}>
            <code>$ {mod.shellCommand}</code>
          </pre>
        </div>

        {/* Interactive Lab Verification Check */}
        <div className="quiz-box">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <h3 className="section-label">Verification check</h3>
            {completedIds.includes(mod.id) && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 12,
                  fontWeight: 500,
                  color: '#115E59'
                }}
              >
                <CheckCircle2 size={15} strokeWidth={1.5} />
                <span>Verified</span>
              </span>
            )}
          </div>
          <p style={{ margin: 0, fontWeight: 500, color: '#0F172A' }}>{mod.quiz.prompt}</p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {mod.quiz.options.map((opt, idx) => {
              let cls = 'quiz-option';
              if (chosenOption === idx) {
                cls += idx === mod.quiz.correctIndex ? ' selected-correct' : ' selected-wrong';
              }
              return (
                <button
                  key={idx}
                  type="button"
                  className={cls}
                  onClick={() => handleAnswer(idx)}
                >
                  {opt}
                </button>
              );
            })}
          </div>

          {isAnswered && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 8,
                backgroundColor: isCorrect ? 'rgba(15, 118, 110, 0.08)' : 'rgba(220, 38, 38, 0.08)',
                border: `1px solid ${isCorrect ? 'rgba(15, 118, 110, 0.25)' : 'rgba(220, 38, 38, 0.25)'}`,
                color: isCorrect ? '#115E59' : '#B91C1C',
                fontSize: 13
              }}
            >
              <strong>{isCorrect ? 'Correct.' : 'Review again.'}</strong> {mod.quiz.explanation}
            </div>
          )}

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              paddingTop: 8,
              borderTop: '1px solid rgba(15, 23, 42, 0.08)',
              flexWrap: 'wrap'
            }}
          >
            <span style={{ fontSize: 12, color: '#475569' }}>{mod.workbenchCue}</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn-secondary"
                disabled={activeIndex === 0}
                onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
              >
                Previous
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={activeIndex === CODELAB_MODULES.length - 1}
                onClick={() =>
                  setActiveIndex((i) => Math.min(CODELAB_MODULES.length - 1, i + 1))
                }
              >
                Next module
              </button>
            </div>
          </div>
        </div>
      </article>
    </div>
  );
}
