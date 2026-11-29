// The install section: the visitor's browser is the solid box.
const browser = navigator.userAgent.includes('Firefox') ? 'firefox' : 'chromium';
document.querySelector(`.dl[data-browser="${browser}"]`)?.setAttribute('data-here', '');
