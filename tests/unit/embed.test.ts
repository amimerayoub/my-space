import { describe, expect, it } from 'vitest';
import { FRAMED_LINKS, framedUrl, searchUrl } from '@/lib/embed';

/* The framed-URL table: what rewrites, what must not be touched, and the
   invariant that a framed link is already in its final form. */

describe('framedUrl', () => {
  it('rewrites Google to the endpoint that allows frames', () => {
    expect(framedUrl('https://www.google.com/search?q=cats&hl=fr').url).toBe(
      'https://www.google.com/webhp?igu=1&q=cats&hl=fr'
    );
    expect(framedUrl('https://www.google.com').url).toBe('https://www.google.com/webhp?igu=1');
    expect(framedUrl('https://www.google.fr/search?q=x').url).toContain('igu=1&q=x');
  });

  it('keeps what the user typed for the address bar', () => {
    const typed = 'https://www.google.com/search?q=cats';
    expect(framedUrl(typed).requested).toBe(typed);
  });

  it('turns YouTube watch, shorts and playlist links into embeds', () => {
    expect(framedUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ').url).toBe(
      'https://www.youtube.com/embed/dQw4w9WgXcQ'
    );
    expect(framedUrl('https://youtu.be/dQw4w9WgXcQ').url).toBe('https://www.youtube.com/embed/dQw4w9WgXcQ');
    expect(framedUrl('https://www.youtube.com/shorts/abc123').url).toBe('https://www.youtube.com/embed/abc123');
    expect(framedUrl('https://www.youtube.com/playlist?list=PL1').url).toBe(
      'https://www.youtube.com/embed/videoseries?list=PL1'
    );
  });

  it('leaves a YouTube channel page alone rather than faking an embed', () => {
    const url = 'https://www.youtube.com/@amimer';
    expect(framedUrl(url).url).toBe(url);
  });

  it('maps the other players to their widget hosts', () => {
    expect(framedUrl('https://vimeo.com/76979871').url).toBe('https://player.vimeo.com/video/76979871');
    expect(framedUrl('https://open.spotify.com/track/abc').url).toBe('https://open.spotify.com/embed/track/abc');
    expect(framedUrl('https://soundcloud.com/artist/track').url).toContain('w.soundcloud.com/player/?url=');
    expect(framedUrl('https://codepen.io/user/pen/xyz').url).toBe('https://codepen.io/embed/xyz');
  });

  it('does not invent a framed form for an unknown site', () => {
    const url = 'https://developer.mozilla.org/en-US/docs/Web';
    const out = framedUrl(url);
    expect(out.url).toBe(url);
    expect(out.note).toBeUndefined();
  });

  it('is idempotent: applying the table twice changes nothing', () => {
    for (const { url } of FRAMED_LINKS) {
      const once = framedUrl(url).url;
      expect(framedUrl(once).url).toBe(once);
    }
  });
});

describe('searchUrl', () => {
  it('searches inside the frame instead of rejecting a bare word', () => {
    const out = searchUrl('cats and dogs');
    expect(out.url).toBe('https://www.google.com/webhp?igu=1&q=cats%20and%20dogs');
    expect(out.note).toBe('search: cats and dogs');
  });
});
