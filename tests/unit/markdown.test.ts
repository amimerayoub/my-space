import { describe, expect, it } from 'vitest';
import { renderMarkdown, excerpt } from '@/lib/markdown';

describe('markdown renderer', () => {
  it('renders the basics', () => {
    const html = renderMarkdown('# Title\n\nSome **bold** and `code`.\n\n- one\n- two\n');
    expect(html).toContain('<h1>Title</h1>');
    expect(html).toContain('<strong>bold</strong>');
    expect(html).toContain('<code>code</code>');
    expect(html).toContain('<li>one</li>');
  });

  it('never lets note content execute', () => {
    const html = renderMarkdown('<script>alert(1)</script>\n\n[click](javascript:alert(1))\n');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('javascript:');
    expect(html).toContain('&lt;script&gt;');
  });

  it('keeps markdown out of search previews', () => {
    expect(excerpt('# Heading\n\n**bold** text here')).toBe('Heading bold text here');
  });
});
