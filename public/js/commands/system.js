import { options, each, join, exists } from './files.js';

const total = (fs, path) => {
  const n = fs.lookup(path, false).node;
  if (!n) throw new Error(`${path}: No such file or directory`);
  return n.type === 'dir' ? fs.readdir(path).reduce((s, x) => s + total(fs, join(path, x.name)), 0)
    : new TextEncoder().encode(n.content).length;
};
const human = (b, on) => !on ? String(Math.ceil(b / 1024)) : b >= 1048576 ? `${(b / 1048576).toFixed(1)}M` : `${(b / 1024).toFixed(1)}K`;

const edit = (file, c) => {
  if (!file) throw new Error('missing file name');
  const text = exists(c.fs, file) ? c.fs.readFile(file) : '';
  return c.ui.view(`nano: ${file}`, text, value => c.fs.writeFile(file, value));
};

export const systemCommands = {
  guide: (_, c) => c.ui.guide(),
  man(args, c) {
    const [name] = args;
    if (name && !Object.hasOwn(c.commands, name)) throw new Error(`no manual entry for ${name}`);
    c.ui.guide(name);
  },
  nano: ([file], c) => edit(file, c),
  less: ([file], c) => c.ui.view(file ?? 'stdin', file ? c.fs.readFile(file) : c.stdin),
  open: ([target = ''], c) => {
    if (!/^https?:\/\//i.test(target)) return edit(target, c);
    c.ui.openUrl(target);
  },
  date([format], c) {
    const d = new Date(), pad = n => String(n).padStart(2, '0');
    const part = { Y: d.getFullYear(), m: pad(d.getMonth() + 1), d: pad(d.getDate()),
      H: pad(d.getHours()), M: pad(d.getMinutes()), S: pad(d.getSeconds()), '%': '%' };
    c.out((format?.startsWith('+') ? format.slice(1).replace(/%([YmdHMS%])/g, (_, k) => part[k]) : d.toString()) + '\n');
  },
  env: (_, c) => c.out(Object.entries(c.env).filter(([k]) => k !== '?').map(([k, v]) => `${k}=${v}\n`).join('')),
  clear: (_, c) => c.ui.clear(),
  reset: (_, c) => c.ui.reset(),
  history: (_, c) => c.out(c.history.map((line, i) => `${String(i + 1).padStart(5)}  ${line}\n`).join('')),
  alias(args, c) {
    if (!args.length) return c.out(Object.entries(c.aliases).map(([k, v]) => `alias ${k}='${v}'\n`).join(''));
    return each(c, args, pair => {
      const at = pair.indexOf('=');
      if (at < 1) throw new Error(`${pair}: use name='command'`);
      c.aliases[pair.slice(0, at)] = pair.slice(at + 1);
    });
  },
  unalias: (a, c) => each(c, a, name => {
    if (!(name in c.aliases)) throw new Error(`${name}: not found`);
    delete c.aliases[name];
  }),
  du(args, c) {
    const { flags, rest } = options(args, 'hs');
    return each(c, rest.length ? rest : ['.'], path => {
      const show = p => c.out(`${human(total(c.fs, p), flags.has('h'))}\t${p}\n`);
      if (!flags.has('s') && c.fs.lookup(path, false).node?.type === 'dir')
        c.fs.readdir(path).filter(n => n.type === 'dir').forEach(n => show(join(path, n.name)));
      show(path);
    });
  },
  file: (a, c) => each(c, a, path => {
    const n = c.fs.get(path, false).node;
    let kind = n.type === 'dir' ? 'directory' : n.type === 'symlink' ? `symbolic link to ${n.content}` : 'text';
    if (n.type === 'file') {
      if (!n.content) kind = 'empty';
      else if (n.content.startsWith('\x1f\x8b')) kind = 'gzip compressed data';
    }
    c.out(`${path}: ${kind}\n`);
  }),
};
