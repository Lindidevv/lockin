import { useMemo } from 'react';
import { marked, Renderer } from 'marked';
import { withoutFrontmatter } from '../../shared/learn';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** [[Page|label]] reads as its label. */
const plainLinks = (md: string) =>
  md.replace(/\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g, (_, page: string, label?: string) => label || page.split('/').pop() || page);

function isSafeHttpUrl(href: string | null | undefined): boolean {
  if (!href) return false;
  try {
    const parsed = new URL(href, 'https://lockin.app');
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const safeRenderer = new Renderer();
// Completely disable raw HTML passthrough so XSS (<img onerror>, <svg onload>, <script>) is impossible
safeRenderer.html = ({ text }) => escapeHtml(text);
// The page already has its one h1, so a note's own top heading sits a level below it.
safeRenderer.heading = function ({ tokens, depth }) {
  const level = Math.max(2, depth);
  return `<h${level}>${this.parser.parseInline(tokens)}</h${level}>\n`;
};
safeRenderer.link = function ({ href, title, tokens }) {
  const label = this.parser.parseInline(tokens);
  if (!isSafeHttpUrl(href)) return label;
  const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
  return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer"${titleAttr} class="underline text-[var(--cobalt)]">${label}</a>`;
};

export function MarkdownView({ content, className = '' }: { content: string; className?: string }) {
  const html = useMemo(() => {
    const out = marked.parse(plainLinks(withoutFrontmatter(content || '')), {
      async: false,
      breaks: true,
      gfm: true,
      renderer: safeRenderer,
    });
    return typeof out === 'string' ? out : '';
  }, [content]);

  return (
    <div
      className={`prose-lockin text-sm leading-relaxed text-[var(--ink)] ${className}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
