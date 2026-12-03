/* Tiny Markdown renderer: escapes first, then applies markup, so user HTML can
   never execute. Supports headings, emphasis, inline/fenced code, lists,
   quotes, rules, links and paragraphs. */

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeUrl(raw: string): string {
  const url = raw.trim();
  if (/^(https?:\/\/|mailto:|#|\/)/i.test(url)) return url;
  return '#';
}

function inline(text: string): string {
  let s = escapeHtml(text);
  // inline code first, so its content is not touched by other rules
  const codes: string[] = [];
  s = s.replace(/`([^`]+)`/g, (_, code: string) => {
    codes.push(code);
    return `\u0000${codes.length - 1}\u0000`;
  });
  s = s
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<em>[image: $1]</em>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, label: string, url: string) => {
      const href = escapeHtml(safeUrl(url.replace(/&amp;/g, '&')));
      return `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`;
    })
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|\W)\*([^*\n]+)\*/g, '$1<em>$2</em>')
    .replace(/(^|\W)_([^_\n]+)_/g, '$1<em>$2</em>')
    .replace(/~~([^~]+)~~/g, '<del>$1</del>');
  // \u0000 marks a stashed inline-code span: our own placeholder, never user input.
  // eslint-disable-next-line no-control-regex
  s = s.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => `<code>${codes[Number(i)]}</code>`);
  return s;
}

export function renderMarkdown(source: string): string {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let list: 'ul' | 'ol' | null = null;
  let inCode = false;
  let codeLang = '';
  let code: string[] = [];
  let inQuote = false;

  const closeList = () => {
    if (list) {
      out.push(`</${list}>`);
      list = null;
    }
  };
  const closeQuote = () => {
    if (inQuote) {
      out.push('</blockquote>');
      inQuote = false;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine;

    if (inCode) {
      if (/^```/.test(line.trim())) {
        out.push(
          `<pre class="md-pre"><code${codeLang ? ` data-lang="${escapeHtml(codeLang)}"` : ''}>${escapeHtml(
            code.join('\n'),
          )}</code></pre>`,
        );
        inCode = false;
        code = [];
        codeLang = '';
      } else {
        code.push(line);
      }
      continue;
    }

    const fence = line.match(/^```(\w*)\s*$/);
    if (fence) {
      closeList();
      closeQuote();
      inCode = true;
      codeLang = fence[1] ?? '';
      continue;
    }

    if (!line.trim()) {
      closeList();
      closeQuote();
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      closeList();
      closeQuote();
      const level = heading[1].length;
      out.push(`<h${level}>${inline(heading[2])}</h${level}>`);
      continue;
    }

    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      closeList();
      closeQuote();
      out.push('<hr />');
      continue;
    }

    const quote = line.match(/^>\s?(.*)$/);
    if (quote) {
      closeList();
      if (!inQuote) {
        out.push('<blockquote>');
        inQuote = true;
      }
      out.push(`<p>${inline(quote[1])}</p>`);
      continue;
    }

    const ul = line.match(/^\s*[-*+]\s+(.*)$/);
    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (ul || ol) {
      closeQuote();
      const kind = ul ? 'ul' : 'ol';
      if (list !== kind) {
        closeList();
        out.push(`<${kind}>`);
        list = kind;
      }
      out.push(`<li>${inline((ul ?? ol)![1])}</li>`);
      continue;
    }

    const task = line.match(/^\s*\[( |x|X)\]\s+(.*)$/);
    if (task) {
      closeQuote();
      if (list !== 'ul') {
        closeList();
        out.push('<ul class="md-tasks">');
        list = 'ul';
      }
      const done = task[1].toLowerCase() === 'x';
      out.push(
        `<li class="md-task${done ? ' is-done' : ''}"><span class="md-check" aria-hidden="true">${
          done ? '✓' : ''
        }</span>${inline(task[2])}</li>`,
      );
      continue;
    }

    closeList();
    closeQuote();
    out.push(`<p>${inline(line)}</p>`);
  }

  if (inCode && code.length) {
    out.push(`<pre class="md-pre"><code>${escapeHtml(code.join('\n'))}</code></pre>`);
  }
  closeList();
  closeQuote();
  return out.join('\n');
}

/** Plain text summary for list previews. */
export function excerpt(markdown: string, length = 120): string {
  const text = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#>*_`~-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > length ? `${text.slice(0, length).trimEnd()}…` : text;
}
