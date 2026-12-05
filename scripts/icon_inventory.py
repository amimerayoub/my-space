#!/usr/bin/env python3
"""Which app shares which icon, and which pack ids are unused.

Reads the three sources of truth (public/icons.json, the app registry, the tool
registry) and prints the table that docs/icons.md quotes. Run it after adding
artwork to see a row move from "shares" to "own".
"""
import json
import re

pack = json.load(open('public/icons.json', encoding='utf-8'))
ids = [k for k in pack if not k.startswith('_')]

apps = re.findall(
    r"id: '([a-z0-9]+)',\n    title: '([^']*)',\n    icon: '[^']*',\n    iconId: '([a-z\-]+)'",
    open('src/apps/index.ts', encoding='utf-8').read(),
)
tools = re.findall(
    r"id: '([a-z\-]+)',\n    name: '([^']*)',\n    description: '[^']*',\n    icon: '[^']*',\n    iconId: '([a-z\-]+)'",
    open('src/services/tools.ts', encoding='utf-8').read(),
)
users: dict[str, list[str]] = {}
for _id, name, icon_id in apps + tools:
    users.setdefault(icon_id, []).append(name)

for path in ('src/components/TopBar.tsx', 'src/components/BootScreen.tsx', 'src/components/DesktopIcons.tsx',
             'src/components/Panels.tsx', 'src/components/Overlays.tsx', 'src/apps/settings/SettingsApp.tsx',
             'src/apps/getstarted/GetStartedApp.tsx', 'src/components/Dock.tsx'):
    for icon_id in re.findall(r'<AppIcon id="([a-z\-]+)"', open(path, encoding='utf-8').read()):
        users.setdefault(icon_id, []).append(f'surface:{path.split("/")[-1]}')

print(f'pack: {len(ids)} ids\n')
spare, shared = [], []
for icon_id in ids:
    who = users.get(icon_id, [])
    if len(who) <= 1:
        print(f'  own    {icon_id:16s} {", ".join(who)}')
    else:
        print(f'  SHARED {icon_id:16s} {len(who)}x  {", ".join(who)}')
        shared.append(icon_id)
    if not who:
        spare.append(icon_id)

missing = sorted({icon_id for _a, _n, icon_id in apps + tools if icon_id not in ids})
print(f'\nspare (no surface yet): {", ".join(spare) or "none"}')
print(f'ids referenced but not in the pack: {", ".join(missing) or "none"}')
print(f'shared ids to split into their own artwork: {", ".join(shared) or "none"}')
