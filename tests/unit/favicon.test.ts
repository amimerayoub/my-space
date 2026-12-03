import { describe, expect, it } from 'vitest';
import { faviconUrlFor, letterIcon, normalizeUrl } from '@/lib/favicon';

describe('desktop website shortcuts', () => {
  it('adds a scheme and rejects anything that is not a web address', () => {
    expect(normalizeUrl('example.com')).toBe('https://example.com/');
    expect(normalizeUrl('localhost:5173')).toBe('http://localhost:5173/');
    expect(normalizeUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeUrl('data:text/html,hi')).toBeNull();
    expect(normalizeUrl('   ')).toBeNull();
  });

  it('falls back to a generated letter tile when there is no favicon host', () => {
    expect(faviconUrlFor('https://example.com')).toContain('example.com');
    expect(letterIcon('emu')).toContain('data:image/svg+xml');
  });
});
