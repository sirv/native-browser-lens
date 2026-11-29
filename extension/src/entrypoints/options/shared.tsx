import { useEffect } from 'react';
import { AlertIcon, DoneIcon } from '@/ui/icons';

/** The list of sections shows the state of each one: a section says when its settings changed. */
export function notifySettingsChanged() {
  window.dispatchEvent(new Event('lens-settings-changed'));
}

/** The one sign of a saved change, beside the field that changed. */
export function Saved({ text = 'Saved' }: { text?: string }) {
  return (
    <span className="small saved-note" role="status">
      <DoneIcon size={14} /> {text}
    </span>
  );
}

export function Problem({ text }: { text: string }) {
  return (
    <div role="alert" className="notice">
      <AlertIcon size={16} />
      <span>{text}</span>
    </div>
  );
}

/** Loads now and again when the window comes back: the person may change things elsewhere meanwhile. */
export function useLoadOnFocus(load: () => unknown) {
  useEffect(() => {
    void load();
    window.addEventListener('focus', load);
    return () => window.removeEventListener('focus', load);
  }, [load]);
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(bytes >= 1e8 ? 0 : 1)} MB`;
  return `${Math.round(bytes / 1e3)} KB`;
}
