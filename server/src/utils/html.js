const sanitizeHtml = require('sanitize-html');

// Rich text allowed in questions, options and explanations. Maths is stored as
// KaTeX source between \( \) or $$ $$ and rendered in the browser.
const RICH_OPTIONS = {
  allowedTags: [
    'b', 'strong', 'i', 'em', 'u', 'sub', 'sup', 'br', 'p', 'div', 'span',
    'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'blockquote', 'code', 'pre',
  ],
  allowedAttributes: {},
  disallowedTagsMode: 'discard',
};

function cleanRich(value) {
  if (value === undefined || value === null) return '';
  return sanitizeHtml(String(value), RICH_OPTIONS).trim();
}

function stripHtml(value) {
  if (!value) return '';
  return sanitizeHtml(String(value), { allowedTags: [], allowedAttributes: {} })
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

module.exports = { cleanRich, stripHtml };
