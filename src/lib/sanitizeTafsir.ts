import DOMPurify from 'dompurify';

const ALLOWED_TAGS = [
  'p',
  'br',
  'span',
  'div',
  'b',
  'strong',
  'i',
  'em',
  'ul',
  'ol',
  'li',
  'blockquote',
  'h3',
  'h4',
];

const ALLOWED_ATTR = ['class', 'dir', 'lang'];

const FORBID_TAGS = ['script', 'style', 'iframe', 'object', 'embed', 'a', 'img', 'svg', 'form', 'input'];

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function containsHtmlMarkup(text: string): boolean {
  return /<\/?[a-z][\s\S]*>/i.test(text);
}

/**
 * Sanitizes authentic tafsir HTML strictly using a DOMPurify allowlist
 * without altering the textual content returned by the upstream source.
 */
export function sanitizeTafsirHtml(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  if (!containsHtmlMarkup(raw)) {
    return escapeHtml(raw);
  }
  if (typeof window !== 'undefined' && DOMPurify.isSupported) {
    return DOMPurify.sanitize(raw, {
      ALLOWED_TAGS,
      ALLOWED_ATTR,
      FORBID_TAGS,
      ALLOW_DATA_ATTR: false,
      KEEP_CONTENT: true,
    });
  }
  // Fail-safe fallback for non-DOM environments: escape all tags so nothing executes
  return escapeHtml(raw);
}
