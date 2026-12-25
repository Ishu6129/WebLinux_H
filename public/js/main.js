import { VFS } from './vfs.js';
import { load, save } from './storage.js';
import { createShell, commands } from './shell.js';
import { view } from './viewer.js';

const $ = id => document.getElementById(id);
let fs = new VFS();

const print = (text, cls = '') => {
  const div = document.createElement('div');
  div.textContent = text;
  div.className = cls;
  $('output').append(div);
  $('screen').scrollTop = $('screen').scrollHeight;
};
const prompt = () => `user@browser-linux:${fs.cwd.replace(/^\/home\/user(?=\/|$)/, '~')}$`;
const tabs = new BroadcastChannel('browser-linux');
// Another tab saved: take its files so this tab does not overwrite them later.
tabs.onmessage = async () => {
  try { const saved = await load('fs'); if (saved) fs.root = VFS.from(saved).root; }
  catch (err) { print(`sync failed: ${err.message}`, 'error'); }
};
const persist = () => save('fs', fs.root).then(() => tabs.postMessage('saved')).catch(e => print(`save failed: ${e.message}`, 'error'));

let run, cursor = null;
const history = [];
const ui = {
  // Persist on every editor save, not only when the editor closes.
  view: (title, text, write) => view(title, text, write && (value => { write(value); persist(); })),
  confirm: text => confirm(text),
  guide: (name = '') => {
    const url = name ? `help.html#${name}` : 'help.html';
    window.open(url, '_blank', 'noopener');
    print(`Guide opened in a new tab. If it was blocked, open /${url}`);
  },
  clear: () => $('output').replaceChildren(),
  reset: () => $('reset').click(),
  openUrl: url => { if (confirm(`Open ${url} in a new tab?`)) window.open(url, '_blank', 'noopener,noreferrer'); },
};
const attach = () => { run = createShell(fs, (text, cls) => print(text.replace(/\n$/, ''), cls), ui, history); };
attach();

let busy = false;
$('line').addEventListener('submit', async e => {
  e.preventDefault();
  if (busy) return;
  busy = true;
  const text = $('input').value;
  $('input').value = '';
  print(`${prompt()} ${text}`);
  await run(text);
  busy = false;
  cursor = null;
  $('input').focus();
  save('history', history).catch(() => {});
  $('prompt').textContent = prompt();
  await persist();
});

function complete(input) {
  const before = input.value.slice(0, input.selectionStart);
  const word = /[^\s|;&<>]*$/.exec(before)[0];
  const slash = word.lastIndexOf('/') + 1;
  const dir = word.slice(0, slash), stem = word.slice(slash);
  let found = [];
  if (!slash && /(^|[|;&])\s*$/.test(before.slice(0, before.length - word.length)))
    found = Object.keys(commands).filter(n => n.startsWith(stem)).map(n => n + ' ');
  else try {
    found = fs.readdir(dir || '.').filter(n => n.name.startsWith(stem))
      .map(n => n.name.replace(/[\s'"\\$*?[\]|&;<>()#]/g, '\\$&') + (n.type === 'dir' ? '/' : ' '));
  } catch {}
  if (found.length === 1) input.setRangeText(dir + found[0], before.length - word.length, before.length, 'end');
  else if (found.length) print(found.join('  '));
}

$('input').addEventListener('keydown', e => {
  const input = e.target, at = input.selectionStart;
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    cursor ??= history.length;
    cursor = Math.min(history.length, Math.max(0, cursor + (e.key === 'ArrowUp' ? -1 : 1)));
    input.value = history[cursor] ?? '';
  } else if (e.key === 'Tab') complete(input);
  else if (e.ctrlKey && e.key === 'l') ui.clear();
  else if (e.ctrlKey && e.key === 'c' && at === input.selectionEnd) { print(`${prompt()} ${input.value}^C`); input.value = ''; }
  else if (e.ctrlKey && e.key === 'a') input.setSelectionRange(0, 0);
  else if (e.ctrlKey && e.key === 'e') input.setSelectionRange(input.value.length, input.value.length);
  else if (e.ctrlKey && e.key === 'u') input.setRangeText('', 0, at, 'end');
  else if (e.ctrlKey && e.key === 'k') input.setRangeText('', at, input.value.length, 'end');
  else return;
  e.preventDefault();
});

$('screen').addEventListener('click', () => { if (!String(getSelection())) $('input').focus(); });

$('export').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(fs.root)], { type: 'application/json' }));
  a.download = 'browser-linux.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$('import').onchange = async e => {
  const file = e.target.files[0];
  if (!file || !confirm('Replace all files with this import?')) return;
  try {
    fs = VFS.from(JSON.parse(await file.text()));
    attach();
    await persist();
    print('Files imported.');
  } catch (err) { print(`import: ${err.message}`, 'error'); }
  e.target.value = '';
  $('prompt').textContent = prompt();
};
$('reset').onclick = async () => {
  if (!confirm('Delete all files and restore the defaults?')) return;
  fs = new VFS();
  history.length = 0;
  await save('history', history).catch(() => {});
  attach();
  await persist();
  $('output').replaceChildren();
  $('prompt').textContent = prompt();
};

try {
  history.push(...(await load('history') ?? []));
  const saved = await load('fs');
  if (saved) { fs = VFS.from(saved); attach(); }
} catch (err) { print(`Could not load saved files: ${err.message}`, 'error'); }
$('prompt').textContent = prompt();
navigator.storage?.persist?.().catch(() => {});
if (!history.length) print('Type help to list commands, or guide for examples.');
