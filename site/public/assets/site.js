// The install panel: the visitor's browser gets the solid button.
const browser = navigator.userAgent.includes('Firefox') ? 'firefox' : 'chromium';
document.querySelector(`.install [data-browser="${browser}"]`)?.setAttribute('data-here', '');
