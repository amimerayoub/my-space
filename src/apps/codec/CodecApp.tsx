import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AppProps } from '@/types';
import { Button, Segmented, Icon } from '@/components/ui';
import { useMachine } from '@/services/machine';

/* ---------------------------------------------------------------------------
   Codec — text transforms and hashes, all on-device. The "codec" and "hash"
   tools in services/tools.ts open this window; the tool picks the first mode.
   ------------------------------------------------------------------------- */

type Mode = 'base64' | 'base64url' | 'hex' | 'url' | 'html' | 'json' | 'jwt' | 'hash';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const toHex = (bytes: Uint8Array) =>
  Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

const b64FromBytes = (bytes: Uint8Array) => {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
};

const bytesFromB64 = (b64: string) => {
  const bin = atob(b64.replace(/\s+/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

const fromB64Url = (value: string) =>
  value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=');

function encode(mode: Mode, input: string): string {
  switch (mode) {
    case 'base64':
      return b64FromBytes(encoder.encode(input));
    case 'base64url':
      return b64FromBytes(encoder.encode(input)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    case 'hex':
      return toHex(encoder.encode(input));
    case 'url':
      return encodeURIComponent(input);
    case 'html':
      return input.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    default:
      return input;
  }
}

function decode(mode: Mode, input: string): string {
  switch (mode) {
    case 'base64':
      return decoder.decode(bytesFromB64(input));
    case 'base64url':
      return decoder.decode(bytesFromB64(fromB64Url(input)));
    case 'hex': {
      const clean = input.replace(/[^0-9a-f]/gi, '');
      const bytes = new Uint8Array(Math.floor(clean.length / 2));
      for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
      return decoder.decode(bytes);
    }
    case 'url':
      return decodeURIComponent(input);
    case 'html':
      return input.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    default:
      return input;
  }
}

/** Decode-only view of a JWT: header, payload, expiry, signature. */
function readJwt(input: string): string {
  const parts = input.trim().split('.');
  if (parts.length < 2) throw new Error('Not a JWT — expected dot-separated parts');
  const claim = (part: string) => JSON.parse(decoder.decode(bytesFromB64(fromB64Url(part))));
  const pretty = (obj: unknown) => JSON.stringify(obj, null, 2);
  const payload = claim(parts[1]);
  const now = Math.floor(Date.now() / 1000);
  const flags: string[] = [];
  if (typeof payload.exp === 'number') {
    flags.push(payload.exp < now ? `expired ${now - payload.exp}s ago` : `valid for ${payload.exp - now}s more`);
  }
  if (typeof payload.nbf === 'number' && payload.nbf > now) flags.push('not valid yet');
  return `header\n${pretty(claim(parts[0]))}\n\npayload${flags.length ? ` — ${flags.join(', ')}` : ''}\n${pretty(payload)}\n\nsignature\n${parts[2] ?? '(none)'}`;
}

const HASHES = ['SHA-1', 'SHA-256', 'SHA-384', 'SHA-512'] as const;
const DECODABLE: Mode[] = ['base64', 'base64url', 'hex', 'url', 'html'];

export default function CodecApp({ props, setTitle }: AppProps) {
  const [mode, setMode] = useState<Mode>(props.mode === 'hash' ? 'hash' : 'base64');
  const [input, setInput] = useState('');
  const [decoding, setDecoding] = useState(false);
  const [algorithms, setAlgorithms] = useState<string[]>(['SHA-256']);
  const [digests, setDigests] = useState<{ alg: string; digest: string }[]>([]);

  useEffect(() => setTitle(mode === 'hash' ? 'Hash' : 'Codec'), [mode, setTitle]);

  const output = useMemo(() => {
    if (mode === 'hash' || !input.trim()) return '';
    try {
      if (mode === 'json') return JSON.stringify(JSON.parse(input), null, 2);
      if (mode === 'jwt') return readJwt(input);
      return decoding ? decode(mode, input) : encode(mode, input);
    } catch (err) {
      return `! ${(err as Error).message}`;
    }
  }, [input, mode, decoding]);

  useEffect(() => {
    if (mode !== 'hash' || !input) {
      setDigests([]);
      return;
    }
    let alive = true;
    void Promise.all(
      algorithms.map(async (alg) => ({
        alg,
        digest: toHex(new Uint8Array(await crypto.subtle.digest(alg, encoder.encode(input)))),
      })),
    ).then((rows) => alive && setDigests(rows));
    return () => {
      alive = false;
    };
  }, [input, mode, algorithms]);

  const copy = useCallback(async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      useMachine.getState().notify({ title: 'Copied', body: 'The result is on the clipboard.', kind: 'success' });
    } catch {
      useMachine.getState().notify({ title: 'Clipboard blocked', body: 'Select the text and copy it manually.', kind: 'warning' });
    }
  }, []);

  const isHash = mode === 'hash';
  const bad = output.startsWith('!');

  return (
    <div className="app codec">
      <header className="app__bar">
        <Segmented
          label="Transform"
          size="sm"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'base64', label: 'Base64' },
            { value: 'base64url', label: 'Base64url' },
            { value: 'hex', label: 'Hex' },
            { value: 'url', label: 'URL' },
            { value: 'html', label: 'HTML' },
            { value: 'json', label: 'JSON' },
            { value: 'jwt', label: 'JWT' },
            { value: 'hash', label: 'Hash' },
          ]}
        />
        <span className="spacer" />
        {!isHash && mode !== 'json' && mode !== 'jwt' && (
          <Button
            size="sm"
            icon="refresh"
            disabled={!DECODABLE.includes(mode)}
            onClick={() => setDecoding((d) => !d)}
          >
            {decoding ? 'Decode' : 'Encode'}
          </Button>
        )}
      </header>

      <div className={`codec__grid ${isHash ? 'codec__grid--hash' : ''}`}>
        <label className="codec__pane">
          <span className="codec__head">
            Input
            {input ? (
              <button type="button" className="codec__clear" onClick={() => setInput('')}>
                Clear
              </button>
            ) : null}
          </span>
          <textarea
            className="codec__ta mono"
            value={input}
            spellCheck={false}
            placeholder={isHash ? 'Text to hash…' : mode === 'jwt' ? 'eyJhbGciOi…' : 'Paste or type…'}
            onChange={(e) => setInput(e.target.value)}
          />
        </label>

        {isHash ? (
          <div className="codec__pane">
            <span className="codec__head">
              Digest
              <span className="codec__algos">
                {HASHES.map((alg) => (
                  <button
                    key={alg}
                    type="button"
                    className={`chip ${algorithms.includes(alg) ? 'is-active' : ''}`}
                    onClick={() =>
                      setAlgorithms((list) =>
                        list.includes(alg) ? (list.length > 1 ? list.filter((a) => a !== alg) : list) : [...list, alg],
                      )
                    }
                  >
                    {alg}
                  </button>
                ))}
              </span>
            </span>
            <div className="codec__digests scroll">
              {digests.map((d) => (
                <button key={d.alg} type="button" className="codec__digest" onClick={() => copy(d.digest)}>
                  <span className="text-xs muted">{d.alg}</span>
                  <code className="mono">{d.digest}</code>
                  <Icon name="copy" size={13} />
                </button>
              ))}
              {!digests.length && <p className="muted text-sm">Nothing to hash yet.</p>}
            </div>
          </div>
        ) : (
          <div className="codec__pane">
            <span className="codec__head">
              Output
              {output && !bad ? (
                <button
                  type="button"
                  className="codec__clear"
                  onClick={() => {
                    setInput(output);
                    if (DECODABLE.includes(mode)) setDecoding((d) => !d);
                  }}
                >
                  Use as input
                </button>
              ) : null}
            </span>
            <textarea className={`codec__ta mono ${bad ? 'is-error' : ''}`} value={output} readOnly spellCheck={false} />
            <span className="codec__foot">
              <Button size="sm" icon="copy" onClick={() => copy(output)} disabled={!output || bad}>
                Copy
              </Button>
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
