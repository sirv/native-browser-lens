import { describe, expect, it, vi } from 'vitest';
import { callerUrlFromStack, formatConsoleArgs, installPageErrorHooks } from './page-console';

describe('page-console', () => {
  it('formats strings, printf specifiers, errors, and circular objects safely', () => {
    expect(formatConsoleArgs(['Hydration failed:', 'expected', 2])).toBe('Hydration failed: expected 2');
    expect(formatConsoleArgs(['Warning: %s failed (%d)', 'SvgTool', 42])).toBe('Warning: SvgTool failed (42)');
    expect(formatConsoleArgs(['%cError%c bad state', 'color:red', ''])).toBe('Error bad state');

    const circular: Record<string, unknown> = { ok: true };
    circular.self = circular;
    expect(formatConsoleArgs(['payload', circular])).toBe('payload {"ok":true,"self":"[Circular]"}');

    const err = new Error('boom');
    expect(formatConsoleArgs([err])).toContain('Error: boom');
  });

  it('extracts the first page caller URL from a stack trace', () => {
    const firefoxStack = [
      'wrappedConsole@moz-extension://abc/content-scripts/page-console.js:42:12',
      'renderSvg@https://www.sirv.studio/assets/create-abc123.js:18:45',
      'dispatch@https://www.sirv.studio/assets/vendor.js:9:1',
    ].join('\n');
    expect(callerUrlFromStack(firefoxStack)).toBe('https://www.sirv.studio/assets/create-abc123.js');

    const chromeStack = [
      'Error',
      '    at wrappedConsole (chrome-extension://xyz/content-scripts/page-console.js:10:5)',
      '    at onClick (https://www.sirv.studio/assets/app.js:120:9)',
    ].join('\n');
    expect(callerUrlFromStack(chromeStack)).toBe('https://www.sirv.studio/assets/app.js');
  });

  it('captures console.error, console.warn, CSP violations, and errors idempotently when captureConsole is true', () => {
    const posted: unknown[] = [];
    const winListeners = new Map<string, Array<(e: unknown) => void>>();
    const docListeners = new Map<string, Array<(e: unknown) => void>>();
    const origError = vi.fn();
    const origWarn = vi.fn();

    const fakeWin = {
      console: { error: origError, warn: origWarn },
      postMessage: (msg: unknown) => posted.push(msg),
      addEventListener: ((type: string, fn: (e: unknown) => void) => {
        const list = winListeners.get(type) ?? [];
        list.push(fn);
        winListeners.set(type, list);
      }) as Window['addEventListener'],
    };
    const fakeDoc = {
      addEventListener: ((type: string, fn: (e: unknown) => void) => {
        const list = docListeners.get(type) ?? [];
        list.push(fn);
        docListeners.set(type, list);
      }) as Document['addEventListener'],
    };

    installPageErrorHooks(fakeWin, fakeDoc, { captureConsole: true });
    // Calling a second time must not double-wrap or duplicate listeners.
    installPageErrorHooks(fakeWin, fakeDoc, { captureConsole: true });

    fakeWin.console.error('Warning: %s broke', 'ImageTo3D');
    fakeWin.console.warn('Deprecated prop');
    expect(origError).toHaveBeenCalledTimes(1);
    expect(origWarn).toHaveBeenCalledTimes(1);

    winListeners.get('error')?.[0]?.({ message: 'ReferenceError: x is not defined', filename: 'https://www.sirv.studio/app.js', lineno: 7 });
    docListeners.get('securitypolicyviolation')?.[0]?.({
      effectiveDirective: 'script-src',
      blockedURI: 'https://evil.example/x.js',
      sourceFile: 'https://www.sirv.studio/create',
      lineNumber: 12,
    });

    expect(posted).toEqual([
      { lensConsole: expect.objectContaining({ level: 'error', text: 'Warning: ImageTo3D broke' }) },
      { lensConsole: expect.objectContaining({ level: 'warning', text: 'Deprecated prop' }) },
      { lensError: 'ReferenceError: x is not defined (https://www.sirv.studio/app.js:7)' },
      {
        lensConsole: {
          level: 'error',
          text: 'Content-Security-Policy: blocked https://evil.example/x.js (script-src)',
          source: 'https://www.sirv.studio/create:12',
        },
      },
    ]);
  });

  it('leaves console untouched when captureConsole is false', () => {
    const origError = vi.fn();
    const origWarn = vi.fn();
    const fakeWin = {
      console: { error: origError, warn: origWarn },
      postMessage: vi.fn(),
      addEventListener: vi.fn() as unknown as Window['addEventListener'],
    };
    installPageErrorHooks(fakeWin, null, { captureConsole: false });
    expect(fakeWin.console.error).toBe(origError);
    expect(fakeWin.console.warn).toBe(origWarn);
  });
});
