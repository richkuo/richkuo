/*
 * Asks a visitor what they came for when they open the homepage's Resources link
 * (richkuo.com/#resources), from outside or from the menu. Asks once per browser.
 * Loaded by src/pages/index.astro, whose CSS variables set its colors and fonts.
 */
(function () {
  // Where "Make my own content" leads. Change it here only.
  var SCRIPTS_URL = 'https://www.scenecutai.com/';
  var STORAGE_KEY = 'rk-resources-choice'; // resources | scripts | dismissed
  var HASH = '#resources';
  var DELAY_MS = 1200; // Lets the page finish scrolling to the section first.

  var answered = false; // For browsers that block storage.
  function alreadyAsked() {
    if (answered) return true;
    try { return !!localStorage.getItem(STORAGE_KEY); } catch (e) { return false; }
  }
  function remember(choice) {
    answered = true;
    try { localStorage.setItem(STORAGE_KEY, choice); } catch (e) {}
  }

  if (typeof HTMLDialogElement === 'undefined' || !HTMLDialogElement.prototype.showModal) return;

  var CSS =
    ':host{display:contents}' +
    '*{box-sizing:border-box}' +
    'dialog{' +
      '--edge:color-mix(in oklab,var(--fg) 30%,transparent);--round:16px;' +
      'width:min(440px,calc(100vw - 32px));max-width:none;max-height:calc(100dvh - 32px);margin:auto;padding:0;overflow:auto;' +
      'background:var(--bg);color:var(--fg);border:1px solid var(--edge);border-radius:var(--round);' +
      'font-family:inherit;font-size:16px;line-height:1.45;text-align:left}' +
    'dialog::backdrop{background:rgba(0,0,0,.55)}' +
    '.body{position:relative;padding:28px 24px 24px}' +
    'h2{margin:0 48px 18px 0;font-family:var(--font-wide);font-size:20px;line-height:1.3;font-weight:600;outline:none}' +
    '.choice{display:block;width:100%;margin:12px 0 0;padding:16px 18px;text-align:left;text-decoration:none;cursor:pointer;' +
      'font:inherit;color:var(--fg);background:transparent;border:1.5px solid var(--fg);border-radius:12px}' +
    '.choice b{display:block;font-size:17px;font-weight:700}' +
    '.choice span{display:block;margin-top:2px;font-size:15px;color:var(--muted)}' +
    '.choice.main{background:var(--fg);color:var(--bg)}' +
    '.choice.main span{color:inherit}' +
    '.close{position:absolute;top:16px;right:14px;width:44px;height:44px;display:grid;place-items:center;cursor:pointer;' +
      'color:inherit;background:transparent;border:0;border-radius:12px}' +
    '.choice:focus-visible,.close:focus-visible{outline:3px solid var(--accent);outline-offset:2px}' +
    '@media (hover:hover){.choice:hover{text-decoration:underline;text-underline-offset:3px}}' +
    '@media (max-width:560px){' +
      'dialog{width:100%;margin:auto 0 0;border-width:1px 0 0;border-radius:var(--round) var(--round) 0 0}' +
      '.body{padding-bottom:calc(24px + env(safe-area-inset-bottom))}}' +
    '@media (prefers-reduced-motion:no-preference){dialog[open]{animation:in .2s ease-out}' +
      '@keyframes in{from{opacity:0;transform:translateY(12px)}}}';

  var HTML =
    '<dialog aria-labelledby="t"><div class="body">' +
      '<h2 id="t" tabindex="-1">What are you here for?</h2>' +
      '<button class="close" type="button" aria-label="Close">' +
        '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg>' +
      '</button>' +
      '<button class="choice" type="button" data-choice="resources">' +
        '<b>Resources and skills</b><span>Stay on this page.</span>' +
      '</button>' +
      '<a class="choice main" data-choice="scripts" target="_blank" rel="noopener noreferrer">' +
        '<b>Make my own content</b><span>Build your brand by copying proven viral video scripts, for free.</span>' +
      '</a>' +
    '</div></dialog>';

  var timer = 0;
  function ask() {
    timer = 0;
    // The visitor may have moved on, or answered in another tab, during the wait.
    if (location.hash !== HASH || alreadyAsked()) return;

    var host = document.createElement('div');
    host.setAttribute('data-visitor-choice', '');
    var root = host.attachShadow({ mode: 'open' });
    root.innerHTML = '<style>' + CSS + '</style>' + HTML;
    document.body.appendChild(host);

    var dialog = root.querySelector('dialog');
    var choice = 'dismissed'; // Esc, the X and a tap outside all count as an answer.
    root.querySelector('a').href = SCRIPTS_URL;

    dialog.addEventListener('click', function (e) {
      var picked = e.target.closest('[data-choice]');
      if (picked) choice = picked.getAttribute('data-choice');
      // The dialog has no padding, so a click on the element itself is a click on the backdrop.
      if (picked || e.target === dialog || e.target.closest('.close')) dialog.close();
    });
    dialog.addEventListener('close', function () {
      remember(choice);
      host.remove();
    });

    dialog.showModal();
    // Start on the question, so a stray Enter or Space can't pick an answer.
    root.querySelector('h2').focus();
  }

  function onVisit() {
    if (location.hash === HASH && !timer && !document.querySelector('[data-visitor-choice]') && !alreadyAsked()) {
      timer = setTimeout(ask, DELAY_MS);
    }
  }
  addEventListener('hashchange', onVisit);
  onVisit();
})();
