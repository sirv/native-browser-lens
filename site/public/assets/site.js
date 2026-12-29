// The visitor's browser gets its own install button: in the hero and, as the solid one, in the install panel.
const browser = navigator.userAgent.includes('Firefox') ? 'firefox' : 'chromium';
for (const el of document.querySelectorAll('[data-for]')) el.hidden = el.dataset.for !== browser;
// Edge installs from the Chrome Web Store too; its button names Edge.
if (/\bEdg\//.test(navigator.userAgent)) for (const el of document.querySelectorAll('.btn[data-for="chromium"]')) el.textContent = el.textContent.replace('Chrome', 'Edge');
document.querySelector(`.install [data-browser="${browser}"]`)?.setAttribute('data-here', '');
