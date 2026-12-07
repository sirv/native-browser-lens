import { installPageErrorHooks } from '@/collector/page-console';

// Runs in the page's MAIN world on granted project sites when the browser has no debugger API
// (Firefox) or when the debugger was declined: captures console.error, console.warn, CSP violations,
// uncaught errors, and unhandled rejections from document_start.
export default defineUnlistedScript(() => {
  installPageErrorHooks(window, document, { captureConsole: true });
});
