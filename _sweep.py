import re

files = {
    'src/image/convert/ConvertLabApp.tsx': '../../components/Icon',
    'src/image/photo/PhotoStudioApp.tsx': '../../components/Icon',
    'src/image/lab/ImageLabApp.tsx': '../../components/Icon',
    'src/image/frame/FrameStudioApp.tsx': '../../components/Icon',
}

STAR = '{favLabel}'
STAR_ICON = "<Icon name=\"star\" size={12} filled={fav} style={{ opacity: fav ? 1 : 0.5, verticalAlign: -1 }} />"

for f, imp in files.items():
    s = open(f, encoding='utf-8').read()
    n0 = len(s)
    # import Icon
    if 'components/Icon' not in s:
        m = re.search(r"^import .*?/kit';?\n", s, re.M)
        s = s[: m.end()] + f"import {{ Icon }} from '{imp}';\n" + s[m.end():]
    # fav button content (the params stay; unused → fine because referenced? no) → also keep param
    if STAR in s:
        s = s.replace(STAR, STAR_ICON)
    elif 'rulesLabelPLACEHOLDER':
        pass
    # send-to caret in footers
    s = s.replace("{t('img.send')} ▾", '{t(\'img.send\')} <Icon name="chevron-down" size={11} style={{ verticalAlign: -1 }} />')
    open(f, 'w', encoding='utf-8', newline='\n').write(s)
    print('ok', f, n0, '->', len(s), 'star:', STAR_ICON in s)

# photo editor undo/redo glyphs
p = 'src/image/photo/editor.tsx'
s = open(p, encoding='utf-8').read()
if 'components/Icon' not in s:
    m = re.search(r"^import .*?/kit';?\n", s, re.M)
    s = s[: m.end()] + "import { Icon } from '@/components/Icon';\n" + s[m.end():]
s = s.replace("""onClick={() => swap(undoStack, redoStack)}>↶</Btn>""",
              """onClick={() => swap(undoStack, redoStack)}><Icon name="undo" size={14} /></Btn>""")
s = s.replace("""onClick={() => swap(redoStack, undoStack)}>↷</Btn>""",
              """onClick={() => swap(redoStack, undoStack)}><Icon name="redo" size={14} /></Btn>""")
open(p, 'w', encoding='utf-8', newline='\n').write(s)
print('editor undo glyphs:', '↶' not in s)

# lab views copy chip
p = 'src/image/lab/views.tsx'
s = open(p, encoding='utf-8').read()
if 'components/Icon' not in s:
    s = "import { Icon } from '@/components/Icon';\n" + s
s = s.replace(chr(39)+"label=\"⧉\""+chr(39), chr(39)+"label=\"Copy\""+chr(39))
open(p, 'w', encoding='utf-8', newline='\n').write(s)

# templates: strip emoji + em-dash demos
p = 'src/image/type/templates.ts'
s = open(p, encoding='utf-8').read()
s = s.replace("'good morning\\nworld ☀'", "'good morning\\nworld'")
s = s.replace("'★ ★ ★'", "'- - -'")
s = s.replace("'— M. R. DE PURIASCAR'", "'M. R. DE PURIASCAR'")
s = s.replace("'one city · one night · no brakes'", "'one city, one night, no brakes'")
s = s.replace("'with A. KARIM · EP 12'", "'with A. KARIM, EP 12'")
open(p, 'w', encoding='utf-8', newline='\n').write(s)
print('templates clean:', '☀' not in s and '★' not in s)
