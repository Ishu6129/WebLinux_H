// Full-screen editor (nano) and pager (less). Resolves when closed.
export function view(title, text, save) {
  return new Promise(resolve => {
    const make = (tag, content = '') => Object.assign(document.createElement(tag), { textContent: content });
    const box = make('div'); box.id = 'viewer';
    const head = make('div', title);
    const area = make('textarea'); area.value = text; area.readOnly = !save; area.spellcheck = false;
    const help = save ? '^O save  ^X exit  ^K cut line  ^U paste  ^G help' : 'space: next page  b: back  q: quit';
    const status = make('div', help);
    const bar = make('nav');
    const button = (label, action) => { const b = make('button', label); b.onclick = action; bar.append(b); };
    box.append(head, area, status, bar);
    document.body.append(box);
    area.focus(); area.setSelectionRange(0, 0);
    let saved = text, clip = '';
    const close = () => { box.remove(); resolve(); };
    const write = () => {
      try { save(area.value); saved = area.value; status.textContent = `Saved. ${help}`; return true; }
      catch (e) { status.textContent = e.message; return false; }
    };
    const exit = () => {
      if (!save || area.value === saved || !confirm('Save changes? (Cancel discards them)') || write()) close();
    };
    if (save) button('Save', write);
    button('Close', exit);
    area.onkeydown = e => {
      const k = e.key.toLowerCase();
      if (!save) {
        if (k === 'q') close();
        else if (k === ' ') area.scrollTop += area.clientHeight;
        else if (k === 'b') area.scrollTop -= area.clientHeight;
        else return;
      } else if (!e.ctrlKey || !'oxkug'.includes(k)) return;
      else if (k === 'o') write();
      else if (k === 'x') exit();
      else if (k === 'k') {
        const start = area.value.lastIndexOf('\n', area.selectionStart - 1) + 1;
        const next = area.value.indexOf('\n', start);
        const end = next < 0 ? area.value.length : next + 1;
        clip = area.value.slice(start, end);
        area.setRangeText('', start, end, 'end');
      } else if (k === 'u') area.setRangeText(clip, area.selectionStart, area.selectionEnd, 'end');
      else status.textContent = `Arrows move, type to edit. ${help}`;
      e.preventDefault();
    };
  });
}
