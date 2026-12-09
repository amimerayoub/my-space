import { describe, expect, it } from 'vitest';
import { computeLite } from '../../src/services/device';

describe('auto performance profile', () => {
  it('runs lite on phones in auto mode', () => {
    expect(computeLite({ performance: 'auto' }, true)).toBe(true);
    expect(computeLite({ performance: 'auto' }, false)).toBe(false);
  });
  it('honours explicit overrides both ways', () => {
    expect(computeLite({ performance: 'lite' }, false)).toBe(true);
    expect(computeLite({ performance: 'full' }, true)).toBe(false);
  });
});
