import { useLayoutEffect, useMemo, useRef } from 'react';
import DOMPurify from 'dompurify';
import renderMathInElement from 'katex/contrib/auto-render';
import 'katex/dist/katex.min.css';
import { cn } from '../lib/format';

const ALLOWED_TAGS = ['b', 'strong', 'i', 'em', 'u', 'sub', 'sup', 'br', 'p', 'div', 'span', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'blockquote', 'code', 'pre'];

const DELIMITERS = [
  { left: '$$', right: '$$', display: true },
  { left: '\\[', right: '\\]', display: true },
  { left: '\\(', right: '\\)', display: false },
];

export const sanitize = (html) => DOMPurify.sanitize(html || '', { ALLOWED_TAGS, ALLOWED_ATTR: [] });

/** Renders stored question HTML safely, with KaTeX maths between \( \) or $$ $$. */
export function MathText({ html, className, as: As = 'div' }) {
  const ref = useRef(null);
  const clean = useMemo(() => sanitize(html), [html]);
  useLayoutEffect(() => {
    if (!ref.current) return;
    try {
      renderMathInElement(ref.current, { delimiters: DELIMITERS, throwOnError: false, strict: 'ignore' });
    } catch (e) {
      // Bad maths source: leave it as plain text
    }
  }, [clean]);
  return <As ref={ref} className={cn('rich-text', className)} dangerouslySetInnerHTML={{ __html: clean }} />;
}

/** Plain text preview of rich content (tables, lists). */
export function plainText(html, max = 120) {
  const div = document.createElement('div');
  div.innerHTML = sanitize(html);
  const text = (div.textContent || '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
