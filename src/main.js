import { App } from './ui/app.js';

function start() {
  try {
    window.harp = new App();
  } catch (err) {
    const box = document.getElementById('status');
    if (box) { box.textContent = 'The instrument could not start: ' + err.message; box.classList.add('visible'); }
    throw err;
  }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();
