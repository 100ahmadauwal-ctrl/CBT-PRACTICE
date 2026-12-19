import { useEffect, useRef, useState } from 'react';
import { Bold, Italic, Underline, Subscript, Superscript, List, Sigma } from 'lucide-react';
import { MathText, sanitize } from './MathText';
import { cn } from '../lib/format';

const TOOLS = [
  { cmd: 'bold', label: 'Bold', Icon: Bold },
  { cmd: 'italic', label: 'Italic', Icon: Italic },
  { cmd: 'underline', label: 'Underline', Icon: Underline },
  { cmd: 'subscript', label: 'Subscript (e.g. H₂O)', Icon: Subscript },
  { cmd: 'superscript', label: 'Superscript (e.g. x²)', Icon: Superscript },
  { cmd: 'insertUnorderedList', label: 'Bullet list', Icon: List },
];

/**
 * Small rich-text editor for questions. Supports bold, italic, underline,
 * sub/superscript and lists, plus maths typed as KaTeX between \( and \).
 */
export function RichTextEditor({ value, onChange, id, invalid, minHeight = 96, placeholder, 'aria-describedby': describedBy, label }) {
  const ref = useRef(null);
  const [preview, setPreview] = useState(false);
  const hasMath = /\\\(|\$\$|\\\[/.test(value || '');

  // Keep the editable area in step with outside changes (e.g. loading a question)
  useEffect(() => {
    const el = ref.current;
    if (el && document.activeElement !== el && el.innerHTML !== (value || '')) el.innerHTML = sanitize(value || '');
  }, [value]);

  const emit = () => onChange(ref.current.innerHTML === '<br>' ? '' : ref.current.innerHTML);

  const exec = (cmd) => {
    ref.current.focus();
    document.execCommand(cmd, false);
    emit();
  };

  const insertMath = () => {
    ref.current.focus();
    document.execCommand('insertText', false, '\\( x^2 \\)');
    emit();
  };

  const onPaste = (e) => {
    // Paste as plain text so formatting from Word does not come along
    e.preventDefault();
    document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
    emit();
  };

  return (
    <div className={cn('rounded border bg-surface', invalid ? 'border-danger' : 'border-line-strong')}>
      <div className="flex flex-wrap items-center gap-0.5 border-b border-line px-1.5 py-1 bg-subtle/60" role="toolbar" aria-label={`Formatting for ${label || 'text'}`}>
        {TOOLS.map(({ cmd, label: l, Icon }) => (
          <button key={cmd} type="button" title={l} aria-label={l} onMouseDown={(e) => e.preventDefault()} onClick={() => exec(cmd)} className="p-2 rounded hover:bg-surface">
            <Icon className="h-4 w-4" aria-hidden />
          </button>
        ))}
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={insertMath}
          className="flex items-center gap-1 px-2 py-1.5 rounded hover:bg-surface text-[0.875rem] font-semibold"
          title="Insert a maths formula"
        >
          <Sigma className="h-4 w-4" aria-hidden /> Formula
        </button>
        {hasMath && (
          <button type="button" onClick={() => setPreview((p) => !p)} className="ml-auto px-2 py-1.5 text-[0.875rem] font-semibold text-brand-text">
            {preview ? 'Hide preview' : 'Preview maths'}
          </button>
        )}
      </div>
      <div
        ref={ref}
        id={id}
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        contentEditable
        suppressContentEditableWarning
        data-placeholder={placeholder}
        onInput={emit}
        onBlur={emit}
        onPaste={onPaste}
        className="rich-text px-3 py-2 focus:outline-none empty:before:content-[attr(data-placeholder)] empty:before:text-ink-muted"
        style={{ minHeight }}
      />
      {preview && hasMath && (
        <div className="border-t border-line px-3 py-2 bg-subtle/40">
          <p className="text-[0.8125rem] font-semibold text-ink-muted mb-1">How students will see it</p>
          <MathText html={value} />
        </div>
      )}
    </div>
  );
}
