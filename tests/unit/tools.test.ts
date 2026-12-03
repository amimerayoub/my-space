import { describe, expect, it } from 'vitest';
import { tools } from '@/services/tools';
import { appRegistry } from '@/apps';

/* A tool is only a promise until its target exists. Five of them once pointed
   at apps that were never written; this is the test that catches that. */
describe('tool registry', () => {
  it('has unique ids', () => {
    const ids = tools.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('points every native tool at a registered app', () => {
    for (const tool of tools.filter((t) => t.mode === 'native')) {
      expect(tool.appId, `${tool.id} has no appId`).toBeTruthy();
      expect(appRegistry[tool.appId!], `${tool.id} → ${tool.appId} is not in the app registry`).toBeTruthy();
    }
  });

  it('gives every external and embedded tool a URL', () => {
    for (const tool of tools.filter((t) => t.mode !== 'native')) {
      expect(/^https?:\/\//.test(tool.url ?? ''), `${tool.id} url`).toBe(true);
    }
  });

  it('states what happens to the user data', () => {
    for (const tool of tools) {
      expect((tool.note ?? '').length, `${tool.id} needs a note`).toBeGreaterThan(20);
    }
  });
});
