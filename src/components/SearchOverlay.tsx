import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './Icon';
import { AppIcon } from './AppIcon';
import { useUi } from '@/services/ui';
import { searchAll } from '@/services/search';
import { useSuiteTools } from '@/services/suiteTools';
import { useT } from '@/services/i18n';
import { Kbd } from './ui';

export function SearchOverlay() {
  const t = useT();
  const open = useUi((s) => s.search);
  // tool names join the index after its lazy chunk lands; re-run the search then
  useSuiteTools(open);
  const [q, setQ] = useState('');
  const [index, setIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  const results = useMemo(() => searchAll(q), [q]);
  const groups = useMemo(() => {
    const out: { group: string; items: typeof results }[] = [];
    for (const r of results) {
      const last = out[out.length - 1];
      if (last && last.group === r.group) last.items.push(r);
      else out.push({ group: r.group, items: [r] });
    }
    return out;
  }, [results]);

  useEffect(() => {
    if (open) {
      setQ('');
      setIndex(0);
    }
  }, [open]);

  useEffect(() => setIndex(0), [q]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('.search-item.is-active')?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  if (!open) return null;

  const run = (i: number) => {
    const item = results[i];
    if (!item) return;
    useUi.getState().setSearch(false);
    item.run();
  };

  let flat = -1;

  return (
    <div
      className="search-overlay"
      onMouseDown={(e) => e.target === e.currentTarget && useUi.getState().setSearch(false)}
    >
      <div className="search-panel" role="dialog" aria-modal="true" aria-label={t('shell.search')}>
        <div className="search-input">
          <Icon name="search" size={16} style={{ color: 'var(--color-accent)' }} />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="apps, notes, files, 12*9, theme dark…"
            aria-label={t('shell.search')}
            role="combobox"
            aria-expanded
            aria-controls="search-results"
          aria-activedescendant={results.length ? `search-opt-${index}` : undefined}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setIndex((i) => Math.min(results.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setIndex((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                run(index);
              }
            }}
          />
          <button type="button" className="icon-btn" aria-label={t('common.close')} onClick={() => useUi.getState().setSearch(false)}>
            <Icon name="close" size={15} />
          </button>
        </div>

        <div className="search-results scroll" id="search-results" role="listbox" aria-label={t("shell.search")} ref={listRef}>
          {!q.trim() ? (
            <p className="search-group">{t('shell.searchHint')}</p>
          ) : !results.length ? (
            <p className="search-group">{t('launcher.noResults')}</p>
          ) : (
            groups.map((g) => (
              <div key={g.group}>
                <p className="search-group">{g.group}</p>
                {g.items.map((r) => {
                  flat += 1;
                  const i = flat;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      role="option"
                      id={`search-opt-${i}`}
                      aria-selected={i === index}
                      className={`search-item ${i === index ? 'is-active' : ''}`}
                      onMouseEnter={() => setIndex(i)}
                      onClick={() => run(i)}
                    >
                      <span className="search-item__icon">
                        {r.iconId ? <AppIcon id={r.iconId} size={24} /> : <Icon name={r.icon} size={15} />}
                      </span>
                      <span className="search-item__text">
                        <span className="search-item__label">{r.label}</span>
                        {r.hint ? <span className="search-item__hint">{r.hint}</span> : null}
                      </span>
                      {i === index ? <span className="search-item__meta">↵</span> : null}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <div className="search-foot">
          <span className="row">
            <Kbd>↑↓</Kbd> select
          </span>
          <span className="row">
            <Kbd>↵</Kbd> open
          </span>
          <span className="row">
            <Kbd>Esc</Kbd> {t('common.close')}
          </span>
        </div>
      </div>
    </div>
  );
}
