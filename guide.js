/* The guide uses the shared viewer in its own document so it cannot change the
 * visitor's pose, reference, selected band, layer or atom tracking. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const dialog = $('guide-dialog');
  if (!dialog) return;
  // Both the header and old bookmarks link to the folded drawing notes.
  const notes = $('guide');
  const openNotes = () => { if (location.hash === '#guide') notes.open = true; };
  openNotes();
  window.addEventListener('hashchange', openNotes);
  $('notes-link')?.addEventListener('click', () => { notes.open = true; });
  const open = $('guide-open');
  // Safari can keep a keyboard outline when a dialog returns focus after a
  // tap. Keep that outline for keyboard use, away from the map for touch.
  document.addEventListener('pointerdown', () => document.body.classList.add('pointer-focus'), true);
  document.addEventListener('keydown', () => document.body.classList.remove('pointer-focus'), true);
  let frame = null;
  open.addEventListener('click', () => {
    if (frame) return;
    if (!dialog.showModal) { location.href = 'index-guide.html'; return; }
    frame = document.createElement('iframe');
    frame.title = '操作指南 · 互动演示';
    frame.src = 'index-guide.html';
    $('guide-player').append(frame);
    document.body.classList.add('guide-open');
    dialog.showModal();
  });
  $('guide-close').addEventListener('click', () => dialog.close());
  window.addEventListener('message', e => {
    if (frame && e.source === frame.contentWindow && e.data === 'kikuchi:close') dialog.close();
  });
  dialog.addEventListener('close', () => {
    frame?.remove();
    frame = null;
    document.body.classList.remove('guide-open');
    open.focus({ preventScroll: true });
  });
})();
