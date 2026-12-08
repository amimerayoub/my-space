p = 'src/image/type/TypeStudioApp.tsx'
s = open(p, encoding='utf-8').read()

def rep(o, n, cnt=1):
    global s
    assert o in s, ('MISS', o[:70])
    s = s.replace(o, n, cnt)

# 1) imports: formatBytes
rep("import { drawDoc } from './draw';", "import { formatBytes } from '../engine/limits';\nimport { drawDoc } from './draw';")

# 2) new state
rep("  const [menuOpen, setMenuOpen] = useState<string | null>(null);",
    "  const [menuOpen, setMenuOpen] = useState<string | null>(null);\n  const [started, setStarted] = useState(false);\n  const [exportOpen, setExportOpen] = useState(false);\n  const [est, setEst] = useState<string | null>(null);")

# 3) toolbar Export button (after delete Btn in ts-bar)
rep("""          <span className="ts-bar__spacer" />
          <span className="muted text-2xs mono" data-testid="ts-dims">""",
    """          <Btn small kind="accent" onClick={() => setExportOpen(true)}>{t('img.ty.export')}</Btn>
          <span className="ts-bar__spacer" />
          <span className="muted text-2xs mono" data-testid="ts-dims">""")

# 4) File menu: replace quick exports with dialog opener
rep("""        { sep: true, label: '', run: () => undefined },
        { label: t('img.ty.menu.exportPng'), hint: '2x', run: () => (setFmt('png'), void doDownload()) },
        { label: t('img.ty.menu.exportJpg'), hint: '2x', run: () => (setFmt('jpeg'), void doDownload()) },
        { label: t('img.ty.menu.exportWebp'), hint: '2x', run: () => (setFmt('webp'), void doDownload()) },""",
    """        { sep: true, label: '', run: () => undefined },
        { label: t('img.ty.menu.export'), hint: 'Ctrl+E', run: () => setExportOpen(true) },""")

# 5) View menu: Projects
rep("""        { label: t('img.ty.tab.templates'), run: () => setPanel('templates') },""",
    """        { label: t('img.ty.projects'), run: () => setStarted(false) },
        { label: t('img.ty.tab.templates'), run: () => setPanel('templates') },""")

# 6) keyboard: Ctrl+E + Escape
rep("""      else if (mod && ev.key.toLowerCase() === 'd') {
        ev.preventDefault();
        dupLayer();
      }""",
    """      else if (mod && ev.key.toLowerCase() === 'd') {
        ev.preventDefault();
        dupLayer();
      } else if (mod && ev.key.toLowerCase() === 'e') {
        ev.preventDefault();
        setExportOpen(true);
      } else if (ev.key === 'Escape') {
        if (exportOpen) setExportOpen(false);
        else if (menuOpen) setMenuOpen(null);
        else if (!started) setStarted(true);
      }""")
rep("  }, [activeLayer?.id, doc.w, doc.h, doc, sel]);", "  }, [activeLayer?.id, doc.w, doc.h, doc, sel, exportOpen, menuOpen, started]);")

# 7) share + estimate helpers after doSaveFile
rep("""  const doSaveFile = async () => {
    const r = await exportBlob();
    if (r) void ctx.save(r.blob, r.name);
  };""",
    """  const doSaveFile = async () => {
    const r = await exportBlob();
    if (r) void ctx.save(r.blob, r.name);
  };
  const shareText = `${docName || 'Type Studio'} - ${t('img.ty.shareTail')} ${location.origin}`;
  const copyShareText = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      ctx.notify({ title: 'Type Studio', body: t('img.ty.shareCopied'), kind: 'success' });
    } catch {
      ctx.notify({ title: 'Type Studio', body: shareText, kind: 'info' });
    }
  };
  const shareDesign = async () => {
    const r = await exportBlob();
    if (!r) return;
    try {
      const file = new File([r.blob], r.name, { type: r.blob.type });
      if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: docName || 'Type Studio', text: shareText });
        return;
      }
    } catch {
      /* user cancelled the sheet: fall through to clipboard */
    }
    await copyShareText();
  };""")

# 8) estimate effect (before `return (` of component): insert after customFonts line
rep("  const customFonts = listFonts().filter((f) => f.custom);\n\n  const MENUS",
    """  const customFonts = listFonts().filter((f) => f.custom);

  useEffect(() => {
    if (!exportOpen) return;
    let on = true;
    setEst(null);
    const id = window.setTimeout(() => {
      void exportBlob().then((r) => on && r && setEst(formatBytes(r.blob.length)));
    }, 250);
    return () => {
      on = false;
      window.clearTimeout(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exportOpen, doc, fmt, quality, scale, bgImg]);

  const MENUS""")

# 9) remove the whole right aside EXPORT panel
i = s.index("      <aside className=\"ts-aside\" aria-label={t('img.ty.export')}>")
j = s.index("      </aside>", i) + len("      </aside>\n")
s = s[:i] + s[j:]

# 10) start screen + export dialog overlays before final root close
rep("""    </div>
  );
}

function fontGuess""",
    """      {!started && (
        <div className="ts-start" role="dialog" aria-modal="true" aria-label={t('img.ty.projects')}>
          <div className="ts-start__head">
            <span className="ts-start__title">
              <Icon name="text" size={16} /> Type Studio
            </span>
            <span className="muted text-2xs">{t('img.ty.startHint')}</span>
            <span className="ts-bar__spacer" />
            {doc.layers.length > 0 && (
              <button className="img-btn img-btn--sm" onClick={() => setStarted(true)}>
                {t('img.ty.continueLast')}
              </button>
            )}
            <button className="img-btn img-btn--sm img-btn--accent" onClick={() => (newDesign(), setStarted(true))}>
              {t('img.ty.newProject')}
            </button>
          </div>
          <div className="ts-start__grid">
            {TEMPLATES.map((tp) => (
              <button key={tp.id} className="ts-start__cell" onClick={() => (useTemplate(tp.id), setStarted(true))}>
                <TplThumb id={tp.id} />
                <span>{tp.name}</span>
              </button>
            ))}
            {savedList.map((d, i2) => (
              <button key={d.name + i2} className="ts-start__cell" onClick={() => (void openDoc(i2), setStarted(true))}>
                <SavedThumb sd={d} />
                <span>{d.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {exportOpen && (
        <div className="cl-modal" role="presentation" onClick={() => setExportOpen(false)}>
          <div className="ts-dialog" role="dialog" aria-modal="true" aria-label={t('img.ty.exportTitle')} onClick={(e) => e.stopPropagation()}>
            <div className="ts-dialog__head">
              <span>{t('img.ty.exportTitle')}</span>
              <button className="ts-mini" aria-label={t('img.ty.close')} onClick={() => setExportOpen(false)}>
                <Icon name="close" size={13} />
              </button>
            </div>
            <TextField label={t('img.ty.docName')} value={docName} onChange={setDocName} />
            <div className="ts-inline-row">
              {(['png', 'jpeg', 'webp'] as const).map((f) => (
                <Toggle key={f} label={f.toUpperCase()} checked={fmt === f} onChange={(v) => v && setFmt(f)} />
              ))}
            </div>
            {fmt !== 'png' && <NumSlider label={t('img.ty.quality')} value={quality} min={40} max={98} unit="%" onChange={setQuality} />}
            <Seg label={t('img.ty.scale')} options={[{ value: '1', label: '1x' }, { value: '2', label: '2x' }, { value: '3', label: '3x' }]} value={String(scale)} onChange={(v) => setScale(Number(v))} />
            <div className="img-kv-row">
              <span className="muted">{t('img.ty.estimate')}</span>
              <span className="mono" data-testid="ts-est">{est ?? t('img.ty.calcSize')}</span>
            </div>
            <div className="ts-share">
              <span className="muted text-2xs">{t('img.ty.shareHint')}</span>
              <span className="ts-share__text mono text-2xs" data-testid="ts-share-text">{shareText}</span>
              <button className="img-btn img-btn--sm" onClick={() => void copyShareText()}>{t('img.ty.copyShareText')}</button>
            </div>
            <div className="ts-dialog__acts">
              <button className="img-btn img-btn--sm img-btn--accent" onClick={() => void doDownload()}>{t('img.ty.download')}</button>
              <button className="img-btn img-btn--sm" onClick={() => void doCopy()}>{t('img.ty.copy')}</button>
              <button className="img-btn img-btn--sm" onClick={() => void doSaveFile()}>{t('img.ty.saveFiles')}</button>
              <button className="img-btn img-btn--sm" onClick={() => void shareDesign()}>{t('img.ty.share')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SavedThumb({ sd }: { sd: SavedDoc }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    let on = true;
    void (async () => {
      await document.fonts.ready;
      const d = parseDoc(sd.doc);
      if (!d || !ref.current || !on) return;
      let img: HTMLImageElement | null = null;
      if (sd.bg) {
        img = new Image();
        img.src = sd.bg;
        await img.decode().catch(() => null);
      }
      const f = 150 / Math.max(d.w, d.h);
      const cv = ref.current;
      cv.width = Math.round(d.w * f);
      cv.height = Math.round(d.h * f);
      drawDoc(cv.getContext('2d')!, d, img && img.naturalWidth ? img : null, f);
    })();
    return () => {
      on = false;
    };
  }, [sd]);
  return <canvas ref={ref} className="ts-tpl__img" />;
}

function fontGuess""")

# 11) effects chips in props panel (after the align/color/caps inline row)
rep("""              <Toggle label="RTL" checked={activeLayer.rtl} onChange={(v) => patchLayer(activeLayer.id, { rtl: v })} />
              <Toggle label="I" checked={activeLayer.italic} onChange={(v) => patchLayer(activeLayer.id, { italic: v })} />
            </div>""",
    """              <Toggle label="RTL" checked={activeLayer.rtl} onChange={(v) => patchLayer(activeLayer.id, { rtl: v })} />
              <Toggle label="I" checked={activeLayer.italic} onChange={(v) => patchLayer(activeLayer.id, { italic: v })} />
            </div>
            <div className="ts-section">{t('img.ty.fx')}</div>
            <div className="ps-fx" role="group" aria-label={t('img.ty.fx')}>
              {FXES.map((x) => (
                <button key={x} aria-pressed={activeLayer.fx === x} className={`ps-fx__b ${activeLayer.fx === x ? 'is-on' : ''}`} onClick={() => patchLayer(activeLayer.id, { fx: x })}>
                  {t('img.ty.fx.' + x)}
                </button>
              ))}
            </div>
            <div className="ts-inline">
              <Toggle label={t('img.ty.gradientFill')} checked={activeLayer.gOn} onChange={(v) => patchLayer(activeLayer.id, { gOn: v })} />
              {activeLayer.gOn && <ColorField label={t('img.ty.color2')} value={activeLayer.g2} onChange={(v) => patchLayer(activeLayer.id, { g2: v })} title={t('img.ty.color2')} />}
            </div>""")

# 12) FXES const
rep("type MenuDef = { label: string;", "const FXES = ['none', 'glow', 'neon', 'outline', 'drop', 'retro', 'emboss'];\n\ntype MenuDef = { label: string;")

open(p, 'w', encoding='utf-8', newline='\n').write(s)
print('app patched')
