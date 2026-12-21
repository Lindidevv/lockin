import { useMemo } from 'react';
import { marked, Renderer } from 'marked';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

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
safeRenderer.link = function ({ href, title, tokens }) {
  const label = this.parser.parseInline(tokens);
  if (!isSafeHttpUrl(href)) return label;
  const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
  return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer"${titleAttr} class="underline text-[var(--cobalt)]">${label}</a>`;
};

export function MarkdownView({ content, className = '' }: { content: string; className?: string }) {
  const html = useMemo(() => {
    const out = marked.parse(content || '', {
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
