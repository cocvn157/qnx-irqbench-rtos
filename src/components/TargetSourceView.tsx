import { useState, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';
import { TARGET_SOURCE_FILES, type TargetSourceFile } from '../engine/targetSources';

const C_KEYWORDS = new Set([
  'if',
  'else',
  'for',
  'while',
  'switch',
  'case',
  'default',
  'return',
  'break',
  'continue',
  'static',
  'inline',
  'const',
  'typedef',
  'struct',
  'enum',
  'sizeof',
  'void',
  'int',
  'char',
  'size_t',
  'uint8_t',
  'uint16_t',
  'uint32_t',
  'uint64_t',
  'int16_t',
  'int32_t',
  'bool'
]);

function highlightCodeLine(line: string, isMakefile: boolean): ReactNode {
  const trimmed = line.trim();
  if (
    trimmed.startsWith('//') ||
    trimmed.startsWith('/*') ||
    trimmed.startsWith('*') ||
    (isMakefile && trimmed.startsWith('#'))
  ) {
    return <span className="tok-comment">{line}</span>;
  }

  if (!isMakefile && trimmed.startsWith('#')) {
    return <span className="tok-macro">{line}</span>;
  }

  const tokens = line.split(/(\s+|[(){}[\],;:=*+-])/);
  return tokens.map((tok, i) => {
    if (!tok) return null;
    if (tok.startsWith('"') && tok.endsWith('"')) {
      return (
        <span key={i} className="tok-string">
          {tok}
        </span>
      );
    }
    if (/^(0x[0-9a-fA-F]+|\d+[ULL]*)$/.test(tok)) {
      return (
        <span key={i} className="tok-number">
          {tok}
        </span>
      );
    }
    if (!isMakefile && C_KEYWORDS.has(tok)) {
      return (
        <span key={i} className="tok-keyword">
          {tok}
        </span>
      );
    }
    if (
      /^(SCHED_APS_|SIGEV_|_NTO_|QIRQ_|SYSPAGE_ENTRY|ClockCycles|InterruptAttachEvent|InterruptWait_r|InterruptUnmask|SchedCtl|ThreadCtl|MsgReceivePulse|ChannelCreate|APS_INIT_DATA)/.test(
        tok
      )
    ) {
      return (
        <span key={i} className="tok-macro">
          {tok}
        </span>
      );
    }
    return tok;
  });
}

export function TargetSourceView() {
  const [selectedId, setSelectedId] = useState<TargetSourceFile['id']>('c');
  const [highlightedLine, setHighlightedLine] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);

  const file = TARGET_SOURCE_FILES.find((f) => f.id === selectedId) ?? TARGET_SOURCE_FILES[0];
  const lines = file.content.replace(/\r\n/g, '\n').split('\n');
  const isMakefile = file.id === 'makefile';

  const jumpToSearch = (search: string) => {
    const idx = lines.findIndex((ln) => ln.includes(search));
    if (idx >= 0) {
      const lineNum = idx + 1;
      setHighlightedLine(lineNum);
      const rowEl = document.getElementById(`src-line-${lineNum}`);
      rowEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const handleCopyFile = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(file.content);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="target-layout">
      <section className="panel" aria-label="QNX Neutrino 8.0 C11 target source code">
        <div className="target-toolbar">
          <div>
            <h2 className="panel-title">QNX Neutrino 8.0 C11 target source</h2>
            <p className="panel-subtitle">{file.description}</p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div className="segmented" role="tablist" aria-label="Target source files">
              {TARGET_SOURCE_FILES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={item.id === file.id}
                  className={`seg-btn mono ${item.id === file.id ? 'active' : ''}`}
                  onClick={() => {
                    setSelectedId(item.id);
                    setHighlightedLine(null);
                  }}
                >
                  {item.filename}
                </button>
              ))}
            </div>

            <button type="button" className="btn-secondary" onClick={handleCopyFile}>
              {copied ? <Check size={15} strokeWidth={1.5} /> : <Copy size={15} strokeWidth={1.5} />}
              <span>{copied ? 'Copied' : 'Copy file'}</span>
            </button>
          </div>
        </div>

        <div className="anchor-row">
          <span style={{ fontSize: 12, fontWeight: 500, color: '#475569' }}>
            Jump to QNX API:
          </span>
          {file.apiAnchors.map((anchor) => (
            <button
              key={anchor.label}
              type="button"
              className="anchor-btn mono"
              onClick={() => jumpToSearch(anchor.search)}
            >
              {anchor.label}
            </button>
          ))}
          <span className="mono tabular" style={{ marginLeft: 'auto', fontSize: 11, color: '#64748B' }}>
            {file.path} · {lines.length} lines · {file.language}
          </span>
        </div>

        <div className="source-viewer-scroll">
          <table className="source-table mono">
            <tbody>
              {lines.map((line, i) => {
                const lineNum = i + 1;
                const isHi = highlightedLine === lineNum;
                return (
                  <tr
                    key={lineNum}
                    id={`src-line-${lineNum}`}
                    className={`source-row ${isHi ? 'highlighted' : ''}`}
                  >
                    <td className="source-line-num tabular">{lineNum}</td>
                    <td className="source-line-code">{highlightCodeLine(line, isMakefile)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
