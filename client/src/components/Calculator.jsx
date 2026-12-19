import { useState, useCallback } from 'react';
import { X } from 'lucide-react';
import { cn } from '../lib/format';

const OPS = { '+': (a, b) => a + b, '−': (a, b) => a - b, '×': (a, b) => a * b, '÷': (a, b) => (b === 0 ? NaN : a / b) };
const tidy = (n) => (Number.isFinite(n) ? String(parseFloat(n.toPrecision(10))) : 'Error');

/** A simple on-screen calculator, like the one in the JAMB CBT software. No eval is used. */
export function useCalculator() {
  const [s, set] = useState({ display: '0', acc: null, op: null, fresh: true });

  const press = useCallback((key) => {
    set((st) => {
      const cur = parseFloat(st.display);
      if (st.display === 'Error' && key !== 'C') return st;
      if (/^[0-9]$/.test(key) || key === '.') {
        if (st.fresh) return { ...st, display: key === '.' ? '0.' : key, fresh: false };
        if (key === '.' && st.display.includes('.')) return st;
        if (st.display.replace(/[-.]/g, '').length >= 12) return st;
        return { ...st, display: st.display === '0' && key !== '.' ? key : st.display + key };
      }
      if (key in OPS) {
        if (st.op && !st.fresh) {
          const r = OPS[st.op](st.acc, cur);
          return { display: tidy(r), acc: r, op: key, fresh: true };
        }
        return { ...st, acc: cur, op: key, fresh: true };
      }
      switch (key) {
        case '=': {
          if (!st.op) return st;
          const r = OPS[st.op](st.acc, cur);
          return { display: tidy(r), acc: null, op: null, fresh: true };
        }
        case 'C':
          return { display: '0', acc: null, op: null, fresh: true };
        case '⌫':
          if (st.fresh) return st;
          return { ...st, display: st.display.length > 1 ? st.display.slice(0, -1) : '0' };
        case '±':
          return { ...st, display: tidy(-cur) };
        case '%':
          return { ...st, display: tidy(cur / 100), fresh: true };
        case '√':
          return { ...st, display: cur < 0 ? 'Error' : tidy(Math.sqrt(cur)), fresh: true };
        case 'x²':
          return { ...st, display: tidy(cur * cur), fresh: true };
        default:
          return st;
      }
    });
  }, []);

  return { ...s, press };
}

const KEYS = ['C', '⌫', '%', '÷', '7', '8', '9', '×', '4', '5', '6', '−', '1', '2', '3', '+', '±', '0', '.', '=', '√', 'x²'];
const KEYMAP = { '*': '×', x: '×', '/': '÷', '-': '−', Enter: '=', '=': '=', Backspace: '⌫', Escape: 'C', Delete: 'C' };

export function Calculator({ onClose }) {
  const calc = useCalculator();

  const onKeyDown = (e) => {
    // Keep exam shortcuts (A-D, N, P, S) from firing while typing sums
    e.stopPropagation();
    const k = KEYMAP[e.key] || e.key;
    if (KEYS.includes(k) || k === '+') {
      e.preventDefault();
      calc.press(k);
    }
  };

  return (
    <section
      aria-label="Calculator"
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className="w-72 bg-surface border border-line-strong rounded-md shadow-lg p-3 focus:outline-none"
    >
      <div className="flex items-center justify-between mb-2">
        <h2 className="text-base">Calculator</h2>
        <button type="button" onClick={onClose} className="p-1.5 rounded hover:bg-subtle" aria-label="Close calculator">
          <X className="h-5 w-5" />
        </button>
      </div>
      <output aria-live="polite" className="block text-right text-2xl font-semibold tabular-nums bg-subtle border border-line rounded px-3 py-2 mb-2 overflow-hidden">
        {calc.op && <span className="text-sm text-ink-muted mr-2">{calc.op}</span>}
        {calc.display}
      </output>
      <div className="grid grid-cols-4 gap-1.5">
        {KEYS.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => calc.press(k)}
            className={cn(
              'min-h-[44px] rounded border font-semibold text-lg',
              k === '=' ? 'bg-brand text-white border-brand' : /[÷×−+]/.test(k) ? 'bg-brand-soft border-brand/30' : 'bg-surface border-line hover:bg-subtle',
              (k === '√' || k === 'x²') && 'col-span-2'
            )}
            aria-label={{ '⌫': 'Delete last digit', C: 'Clear', '±': 'Change sign', '√': 'Square root', 'x²': 'Square' }[k] || k}
          >
            {k}
          </button>
        ))}
      </div>
    </section>
  );
}
