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

/**
 * Safely converts authentic tafsir HTML into readable plain Arabic text
 * with preserved paragraph breaks (for sharing as text, PNG image, or Word DOCX).
 */
export function tafsirHtmlToPlainText(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  if (!containsHtmlMarkup(raw)) {
    return raw.trim();
  }
  const cleanHtml =
    typeof window !== 'undefined' && DOMPurify.isSupported
      ? DOMPurify.sanitize(raw, {
          ALLOWED_TAGS: ['p', 'br', 'div', 'li', 'h3', 'h4', 'blockquote'],
          ALLOWED_ATTR: [],
          FORBID_TAGS,
          ALLOW_DATA_ATTR: false,
          KEEP_CONTENT: true,
        })
      : raw.replace(/<[^>]+>/g, ' ');

  if (typeof DOMParser !== 'undefined') {
    try {
      const doc = new DOMParser().parseFromString(cleanHtml, 'text/html');
      doc.querySelectorAll('br').forEach((el) => el.replaceWith('\n'));
      doc.querySelectorAll('p, div, li, h3, h4, blockquote').forEach((el) => {
        el.append('\n');
      });
      return (doc.body.textContent || '')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .replace(/[ \t]{2,}/g, ' ')
        .trim();
    } catch {
      // Fall through to plain tag-strip fallback
    }
  }

  return cleanHtml
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h3|h4|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

