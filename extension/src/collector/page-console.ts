const MAX_TEXT = 2000;
const MAX_ARG_LEN = 500;
const MAX_SOURCE_LEN = 500;

/** Formats one value passed to console.error / console.warn without throwing on circular or exotic values. */
function formatValue(val: unknown): string {
  if (typeof val === 'string') return val;
  if (val === null || val === undefined || typeof val === 'number' || typeof val === 'boolean' || typeof val === 'bigint') {
    return String(val);
  }
  if (typeof val === 'symbol') return val.toString();
  if (typeof val === 'function') return `[Function ${val.name || 'anonymous'}]`;
  if (val instanceof Error) {
    return (val.stack || `${val.name}: ${val.message}`).slice(0, MAX_TEXT);
  }
  if (typeof Element !== 'undefined' && val instanceof Element) {
    const id = val.id ? `#${val.id}` : '';
    return `<${val.tagName.toLowerCase()}${id}>`;
  }
  try {
    const seen = new WeakSet<object>();
    const json = JSON.stringify(val, (_key, v) => {
      if (typeof v === 'bigint') return `${v}n`;
      if (typeof v === 'object' && v !== null) {
        if (seen.has(v)) return '[Circular]';
        seen.add(v);
      }
      return v;
    });
    if (typeof json === 'string') return json.slice(0, MAX_ARG_LEN);
  } catch {
    // Fall through to String()
  }
  try {
    return String(val).slice(0, MAX_ARG_LEN);
  } catch {
    return '[Unserializable]';
  }
}

/** Formats console.error / console.warn arguments, honoring basic %s/%d/%i/%f/%o/%O/%c substitutions. */
export function formatConsoleArgs(args: unknown[]): string {
  if (args.length === 0) return '';
  const first = args[0];
  if (typeof first === 'string' && args.length > 1 && /%[sdifoOc%]/.test(first)) {
    let idx = 1;
    const formatted = first.replace(/%([sdifoOc%])/g, (match, spec: string) => {
      if (spec === '%') return '%';
      if (idx >= args.length) return match;
      const arg = args[idx++];
      if (spec === 'c') return '';
      if (spec === 'd' || spec === 'i') return String(Number.parseInt(String(arg), 10));
      if (spec === 'f') return String(Number.parseFloat(String(arg)));
      return formatValue(arg);
    });
    const rest = args.slice(idx).map(formatValue);
    return [formatted, ...rest].filter(Boolean).join(' ').trim().slice(0, MAX_TEXT);
  }
  return args.map(formatValue).join(' ').trim().slice(0, MAX_TEXT);
}

/** Extracts the first http(s) caller URL from an Error stack, skipping extension frames. */
export function callerUrlFromStack(stack: string | undefined): string | undefined {
  if (!stack) return undefined;
  for (const line of stack.split('\n').slice(1)) {
    if (line.includes('extension://') || line.includes('page-console')) continue;
    const match = line.match(/https?:\/\/[^\s)]+/);
    if (match) return match[0].replace(/:\d+:\d+$/, '').slice(0, MAX_SOURCE_LEN);
  }
  return undefined;
}

export interface PageConsoleMessage {
  level: 'error' | 'warning';
  text: string;
  source?: string;
}

interface HookWindow {
  __lensErrors?: boolean;
  __lensConsole?: boolean;
  console: Pick<Console, 'error' | 'warn'>;
  postMessage: (message: unknown, targetOrigin: string) => void;
  addEventListener: Window['addEventListener'];
}

interface HookDocument {
  addEventListener: Document['addEventListener'];
}

/**
 * Installs page-world listeners for uncaught errors, unhandled rejections, and (when `captureConsole`
 * is true, i.e. Firefox or Chrome without debugger) `console.error`, `console.warn`, and CSP violations.
 * Idempotent: safe to run both from `document_start` registration and ad-hoc `executeScript`.
 */
export function installPageErrorHooks(
  win: HookWindow,
  doc: HookDocument | null,
  opts: { captureConsole: boolean },
): void {
  const tellError = (text: unknown) => {
    const clean = String(text ?? '').trim().slice(0, MAX_TEXT);
    if (!clean) return;
    try {
      win.postMessage({ lensError: clean }, '*');
    } catch {
      // Ignore cross-realm/postMessage failures
    }
  };

  const tellConsole = (level: 'error' | 'warning', text: string, source?: string) => {
    const clean = text.trim().slice(0, MAX_TEXT);
    if (!clean) return;
    try {
      const payload: PageConsoleMessage = source ? { level, text: clean, source: source.slice(0, MAX_SOURCE_LEN) } : { level, text: clean };
      win.postMessage({ lensConsole: payload }, '*');
    } catch {
      // Ignore postMessage failures
    }
  };

  if (!win.__lensErrors) {
    win.__lensErrors = true;
    win.addEventListener('error', (e) => {
      if (e.message) tellError(e.filename ? `${e.message} (${e.filename}:${e.lineno})` : e.message);
    });
    win.addEventListener('unhandledrejection', (e) => {
      const reason = e.reason as { stack?: unknown } | undefined;
      tellError(`Unhandled rejection: ${reason?.stack ?? e.reason}`);
    });
  }

  if (opts.captureConsole && !win.__lensConsole) {
    win.__lensConsole = true;
    const wrap = (method: 'error' | 'warn', level: 'error' | 'warning') => {
      const orig = win.console?.[method];
      if (typeof orig !== 'function') return;
      win.console[method] = function wrappedConsole(...args: unknown[]) {
        try {
          return orig.apply(this, args);
        } finally {
          try {
            const text = formatConsoleArgs(args);
            if (text) tellConsole(level, text, callerUrlFromStack(new Error().stack));
          } catch {
            // Never break page console calls
          }
        }
      };
    };
    wrap('error', 'error');
    wrap('warn', 'warning');

    doc?.addEventListener('securitypolicyviolation', (e) => {
      const directive = e.effectiveDirective || e.violatedDirective || 'policy';
      const blocked = e.blockedURI || 'inline';
      const loc = e.sourceFile ? (e.lineNumber ? `${e.sourceFile}:${e.lineNumber}` : e.sourceFile) : undefined;
      tellConsole('error', `Content-Security-Policy: blocked ${blocked} (${directive})`, loc);
    });
  }
}
