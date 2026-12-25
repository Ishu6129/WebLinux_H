// Writes public/help.html. Every output shown comes from running the real shell.
import { writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { VFS } from '../public/js/vfs.js';
import { createShell, commands } from '../public/js/shell.js';

const setup = 'echo -e "banana\\napple\\napple" > fruits.txt; echo -e "banana\\ncherry" > other.txt; mkdir docs; echo hello > docs/note.txt';
// [command, syntax, what it does, example or null, note]
const groups = {
  'Files and folders': [
    ['pwd', 'pwd', 'Show the current folder.', 'pwd'],
    ['cd', 'cd [folder]', 'Change folder. With no folder, go home.', 'cd docs && pwd'],
    ['ls', 'ls [-l -a -R -h -1] [path]', 'List files.', 'ls'],
    ['mkdir', 'mkdir [-p] folder', 'Create a folder. -p creates parents.', 'mkdir -p a/b && ls a'],
    ['rmdir', 'rmdir folder', 'Remove an empty folder.', 'mkdir tmp && rmdir tmp && ls'],
    ['touch', 'touch file', 'Create an empty file or update its time.', 'touch new.txt && ls new.txt'],
    ['rm', 'rm [-r -f -i] path', 'Delete. -r for folders, -i asks first.', 'rm -r docs && ls'],
    ['cp', 'cp [-r] source target', 'Copy.', 'cp fruits.txt copy.txt && cat copy.txt'],
    ['mv', 'mv source target', 'Move or rename.', 'mv other.txt docs && ls docs'],
    ['ln', 'ln -s target link', 'Create a symbolic link.', 'ln -s docs/note.txt n && cat n'],
    ['chmod', 'chmod mode file', 'Change permissions (644 or u+x).', 'chmod u-r fruits.txt; cat fruits.txt'],
    ['du', 'du [-s -h] [path]', 'Show size (KB by default).', 'du -sh docs'],
    ['file', 'file path', 'Show the type of a path.', 'file docs fruits.txt'],
  ],
  'Text': [
    ['cat', 'cat [file...]', 'Print files.', 'cat fruits.txt'],
    ['echo', 'echo [-n -e] text', 'Print text.', 'echo -e "a\\nb"'],
    ['head', 'head [-n N] [file]', 'First N lines (default 10).', 'head -n 1 fruits.txt'],
    ['tail', 'tail [-n N] [file]', 'Last N lines (default 10).', 'tail -n 1 fruits.txt'],
    ['wc', 'wc [-l -w -c] [file]', 'Count lines, words and bytes.', 'wc fruits.txt'],
    ['grep', 'grep [-i -r -n -v -c] pattern [file]', 'Find matching lines. Uses JavaScript regex.', 'grep -n apple fruits.txt'],
    ['find', 'find [path] [-name p] [-type f|d|l] [-maxdepth N]', 'Search for paths.', 'find . -name "*.txt"'],
    ['sort', 'sort [-r -n -u] [file]', 'Sort lines.', 'sort -u fruits.txt'],
    ['uniq', 'uniq [-c -d] [file]', 'Merge repeated neighbouring lines.', 'uniq -c fruits.txt'],
    ['diff', 'diff file1 file2', 'Show differences in unified format.', 'diff fruits.txt other.txt'],
    ['xargs', 'xargs command', 'Pass input words to a command as arguments.', 'echo fruits.txt | xargs wc -l'],
    ['gzip', 'gzip file', 'Compress a file to file.gz.', 'gzip fruits.txt && ls'],
    ['gunzip', 'gunzip file.gz', 'Decompress.', 'gzip fruits.txt && gunzip fruits.txt.gz && cat fruits.txt'],
  ],
  'Editor and viewer': [
    ['nano', 'nano file', 'Edit a file.', null, 'Ctrl+O save, Ctrl+X exit, Ctrl+K cut line, Ctrl+U paste, Ctrl+G help.'],
    ['less', 'less [file]', 'Read a file or piped input page by page.', null, 'Space next page, b back, q quit.'],
    ['open', 'open file-or-url', 'Edit a file, or open an http(s) link after you confirm.', null, 'Example: open https://example.com'],
  ],
  'Shell': [
    ['man', 'man [command]', 'Open this guide, at one command if you name it.', null, 'Example: man grep'],
    ['guide', 'guide', 'Open this guide.', null],
    ['help', 'help', 'List all commands.', 'help'],
    ['history', 'history', 'Show past commands. !! repeats the last one, !n repeats line n.', 'history'],
    ['alias', "alias name='command'", 'Create a shortcut. No aliases are predefined. It lasts until reload and cannot contain pipes or redirects.', "alias ll='ls -l'; alias"],
    ['unalias', 'unalias name', 'Remove a shortcut.', "alias l='ls'; unalias l; alias"],
    ['export', 'export NAME=value', 'Set a variable for this session.', 'export X=hi; echo "$X"'],
    ['env', 'env', 'List variables.', 'env'],
    ['date', 'date [+%Y-%m-%d %H:%M:%S]', 'Show date and time.', 'date +%Y-%m-%d'],
    ['clear', 'clear', 'Clear the screen.', null],
    ['reset', 'reset', 'Delete all files and restore defaults, after you confirm.', null],
  ],
};

const documented = Object.values(groups).flat().map(c => c[0]);
const missing = Object.keys(commands).filter(n => !documented.includes(n));
if (missing.length || documented.length !== Object.keys(commands).length) throw new Error(`guide out of date: ${missing}`);

const esc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
async function capture(line) {
  let out = '';
  const run = createShell(new VFS(), t => { out += t.endsWith('\n') ? t : `${t}\n`; });
  await run(setup); await run('history'); out = '';
  await run(line);
  return out;
}

const css = `
:root { --bg:#101a24; --card:#172533; --line:#2c4054; --text:#d8e1e8; --muted:#93a8ba; --ok:#7fd88f; --link:#82b7ff; }
* { box-sizing: border-box; }

body { margin: 0; background: var(--bg); color: var(--text); font: 16px/1.6 system-ui, sans-serif; }
a { color: var(--link); text-decoration: none; }
a:hover, a:focus-visible { text-decoration: underline; }
code, pre, h3 { font-family: ui-monospace, "Cascadia Mono", Menlo, Consolas, monospace; }
.layout { display: grid; grid-template-columns: 15rem minmax(0, 1fr); gap: 3rem; max-width: 70rem; margin: auto; padding: 2rem 1.5rem; }
nav { position: sticky; top: 1rem; align-self: start; max-height: calc(100vh - 2rem); overflow: auto; }
nav strong { display: block; margin-top: 1rem; }
nav div { display: flex; flex-wrap: wrap; gap: 0 .8rem; }
h1 { margin: 0; font-size: 2rem; line-height: 1.2; }
h2 { margin: 3rem 0 1rem; }
section { background: var(--card); border: 1px solid var(--line); border-radius: 8px; padding: 1rem 1.25rem; margin-bottom: 1rem; scroll-margin-top: 1rem; }
section:target { border-color: var(--ok); }
h3 { margin: 0; color: var(--ok); }
p { margin: .4rem 0; }
.muted { color: var(--muted); }
pre { background: var(--bg); border-radius: 6px; padding: .8rem 1rem; margin: .6rem 0 0; overflow-x: auto; line-height: 1.45; }
pre b { color: var(--ok); font-weight: 600; }
@media (max-width: 45rem) { .layout { grid-template-columns: minmax(0, 1fr); gap: 1rem; } nav { position: static; max-height: none; } }
`;

let body = '', nav = '';
for (const [title, list] of Object.entries(groups)) {
  body += `<h2>${title}</h2>\n`;
  nav += `<strong>${title}</strong><div>${list.map(([n]) => `<a href="#${n}">${n}</a>`).join('')}</div>\n`;
  for (const [name, syntax, text, example, note] of list) {
    body += `<section id="${name}">\n<h3>${name}</h3>\n<p>${esc(text)}</p>\n<p class="muted">Syntax: <code>${esc(syntax)}</code></p>\n`;
    if (note) body += `<p>${esc(note)}</p>\n`;
    if (example) body += `<pre><b>$ ${esc(example)}</b>\n${esc(await capture(example))}</pre>\n`;
    body += '</section>\n';
  }
}
const hash = createHash('sha256').update(css).digest('base64');

writeFileSync(new URL('../public/help.html', import.meta.url), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'sha256-${hash}'">
<title>Command guide: browser-linux</title>
<style>${css}</style>
</head>
<body>
<div class="layout">
<nav aria-label="Commands"><a href="index.html">Back to the terminal</a>
${nav}</nav>
<main>
<h1>Command guide</h1>
<p class="muted">Type <code>man grep</code> in the terminal to jump to a command. Dates and sizes in examples will differ on your machine.</p>
<p>Examples start with these files in your home folder:</p>
<pre>${esc(setup.split('; ').join('\n'))}</pre>
<h2>Operators and keys</h2>
<section>
<p>Pipes <code>|</code>, redirects <code>&gt; &gt;&gt; &lt;</code>, chaining <code>&amp;&amp; || ;</code>, quotes, <code>$VAR</code>, <code>$?</code>, <code>~</code> and wildcards <code>* ? [ ]</code>.</p>
<p>Up and Down: history. Tab: complete. Ctrl+L: clear. Ctrl+C: discard the line. Ctrl+A, E: start, end. Ctrl+U, K: delete to start, end.</p>
</section>
${body}</main>
</div>
</body>
</html>
`);
console.log(`${documented.length} commands documented`);
