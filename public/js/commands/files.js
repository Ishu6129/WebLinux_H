export function options(args, allowed) {
  const flags = new Set(), rest = [];
  let done = false;
  for (const a of args) {
    if (!done && a === '--') done = true;
    else if (!done && a.length > 1 && a[0] === '-') for (const f of a.slice(1)) {
      if (!allowed.includes(f)) throw new Error(`invalid option -- '${f}'`);
      flags.add(f);
    } else rest.push(a);
  }
  return { flags, rest };
}

// Runs fn for every item, reports failures, keeps going.
export function each(ctx, items, fn) {
  if (!items.length) throw new Error('missing operand');
  let status = 0;
  for (const item of items) try { fn(item); } catch (e) { ctx.err(e.message); status = 1; }
  return status;
}

export const exists = (fs, p) => { try { return fs.lookup(p, false).node; } catch { return null; } };
const isDir = (fs, p) => { try { return fs.get(p).node.type === 'dir'; } catch { return false; } };
export const base = p => p.replace(/\/+$/, '').split('/').pop();
export const join = (dir, name) => `${dir.replace(/\/+$/, '')}/${name}`;

export function readInputs(ctx, files, fn) {
  if (!files.length) { fn(ctx.stdin, ''); return 0; }
  return each(ctx, files, f => fn(f === '-' ? ctx.stdin : ctx.fs.readFile(f), f));
}

function modeString(n) {
  const type = { dir: 'd', symlink: 'l', file: '-' }[n.type];
  const bits = [...'rwxrwxrwx'].map((c, i) => (n.mode & (0o400 >> i) ? c : '-'));
  if (n.mode & 0o1000) bits[8] = bits[8] === 'x' ? 't' : 'T';
  return type + bits.join('');
}

function ls(args, ctx) {
  const { flags, rest } = options(args, 'laRh1');
  const { fs } = ctx;
  const size = n => {
    const bytes = new TextEncoder().encode(n.content ?? '').length;
    return flags.has('h') && bytes >= 1024 ? `${(bytes / 1024).toFixed(1)}K` : String(bytes);
  };
  const show = (n, name) => {
    const info = flags.has('l')
      ? `${modeString(n)} ${n.owner} ${n.group} ${size(n).padStart(6)} ${new Date(n.mtime).toISOString().slice(0, 16).replace('T', ' ')} `
      : '';
    const link = flags.has('l') && n.type === 'symlink' ? ` -> ${n.content}` : '';
    ctx.out(`${info}${name}${link}\n`, n.type === 'dir' ? 'dir' : '');
  };
  const list = (path, heading) => {
    if (heading) ctx.out(`${path}:\n`);
    const entries = fs.readdir(path).filter(n => flags.has('a') || !n.name.startsWith('.'));
    entries.forEach(n => show(n, n.name));
    if (flags.has('R')) entries.filter(n => n.type === 'dir').forEach(n => list(join(path, n.name), true));
  };
  return each(ctx, rest.length ? rest : ['.'], p => {
    const { node } = fs.get(p, !flags.has('l'));
    node.type === 'dir' ? list(p, rest.length > 1 || flags.has('R')) : show(node, p);
  });
}

function copy(fs, from, to, recursive) {
  const src = fs.get(from, false);
  const dest = fs.lookup(to);
  if (dest.path === src.path) throw new Error(`${from}: source and destination are the same`);
  if (src.node.type === 'symlink' && recursive) return fs.symlink(src.node.content, to);
  if (!isDir(fs, from)) return fs.writeFile(to, fs.readFile(from));
  if (!recursive) throw new Error(`${from}: is a directory (use -r)`);
  if (dest.path.startsWith(src.path + '/')) throw new Error(`${from}: cannot copy into itself`);
  if (!exists(fs, to)) fs.mkdir(to);
  fs.readdir(from).forEach(n => copy(fs, join(from, n.name), join(to, n.name), true));
}

function transfer(args, ctx, allowed, action) {
  const { flags, rest } = options(args, allowed);
  const dest = rest.pop();
  if (!rest.length) throw new Error('missing file operand');
  const intoDir = isDir(ctx.fs, dest);
  if (rest.length > 1 && !intoDir) throw new Error(`${dest}: not a directory`);
  return each(ctx, rest, src => action(src, intoDir ? join(dest, base(src)) : dest, flags));
}

function slice(args, ctx, fromEnd) {
  let count = 10;
  if (args[0] === '-n') {
    count = Number(args[1]); args = args.slice(2);
    if (!Number.isInteger(count) || count < 0) throw new Error('invalid line count');
  }
  return readInputs(ctx, args, text => {
    const lines = text.match(/[^\n]*\n|[^\n]+/g) ?? [];
    ctx.out((fromEnd ? lines.slice(Math.max(lines.length - count, 0)) : lines.slice(0, count)).join(''));
  });
}

function newMode(spec, old) {
  if (/^[0-7]{3,4}$/.test(spec)) return parseInt(spec, 8);
  return spec.split(',').reduce((mode, clause) => {
    const m = /^([ugoa]*)([+=-])([rwx]*)$/.exec(clause);
    if (!m) throw new Error(`invalid mode: ${spec}`);
    const who = !m[1] || m[1].includes('a') ? 'ugo' : m[1];
    const perm = [...m[3]].reduce((v, c) => v | { r: 4, w: 2, x: 1 }[c], 0);
    for (const w of new Set(who)) {
      const shift = { u: 6, g: 3, o: 0 }[w];
      if (m[2] === '=') mode &= ~(7 << shift);
      mode = m[2] === '-' ? mode & ~(perm << shift) : mode | (perm << shift);
    }
    return mode;
  }, old);
}

export const commands = {
  ls,
  pwd: (_, c) => c.out(c.fs.cwd + '\n'),
  cd: (a, c) => c.fs.chdir(a[0] ?? c.env.HOME),
  echo(args, c) {
    let newline = true, escapes = false;
    while (/^-[ne]+$/.test(args[0])) {
      if (args[0].includes('n')) newline = false;
      if (args[0].includes('e')) escapes = true;
      args = args.slice(1);
    }
    let text = args.join(' ');
    if (escapes) text = text.replace(/\\([nt\\])/g, (_, x) => ({ n: '\n', t: '\t', '\\': '\\' }[x]));
    c.out(text + (newline ? '\n' : ''));
  },
  export: (a, c) => each(c, a, pair => {
    const m = /^([A-Za-z_]\w*)=(.*)$/s.exec(pair);
    if (!m) throw new Error(`${pair}: use NAME=value`);
    c.env[m[1]] = m[2];
  }),
  cat: (a, c) => readInputs(c, a, text => c.out(text)),
  head: (a, c) => slice(a, c, false),
  tail: (a, c) => slice(a, c, true),
  wc(args, c) {
    const { flags, rest } = options(args, 'lwc');
    return readInputs(c, rest, (text, name) => {
      const counts = { l: text.split('\n').length - 1, w: (text.match(/\S+/g) ?? []).length,
        c: new TextEncoder().encode(text).length };
      const picked = [...'lwc'].filter(k => !flags.size || flags.has(k)).map(k => counts[k]);
      c.out(`${picked.join(' ')}${name && ` ${name}`}\n`);
    });
  },
  mkdir(args, c) {
    const { flags, rest } = options(args, 'p');
    return each(c, rest, p => {
      if (!flags.has('p')) return c.fs.mkdir(p);
      let path = p.startsWith('/') ? '/' : '';
      for (const part of p.split('/').filter(Boolean)) {
        path += part;
        if (!isDir(c.fs, path)) c.fs.mkdir(path);
        path += '/';
      }
    });
  },
  rmdir: (a, c) => each(c, a, p => {
    if (c.fs.get(p, false).node.type !== 'dir') throw new Error(`${p}: not a directory`);
    c.fs.remove(p);
  }),
  touch: (a, c) => each(c, a, p => {
    if (exists(c.fs, p)) c.fs.writeFile(p, '', true); else c.fs.writeFile(p, '');
  }),
  rm(args, c) {
    const { flags, rest } = options(args, 'rfi');
    if (!rest.length && flags.has('f')) return 0;
    return each(c, rest, p => {
      if (flags.has('f') && !exists(c.fs, p)) return;
      const recursive = flags.has('r');
      if (c.fs.get(p, false).node.type === 'dir' && !recursive) throw new Error(`${p}: is a directory`);
      if (flags.has('i') && !c.ui.confirm(`remove ${p}?`)) return;
      c.fs.remove(p, recursive);
    });
  },
  cp: (a, c) => transfer(a, c, 'r', (from, to, f) => copy(c.fs, from, to, f.has('r'))),
  mv: (a, c) => transfer(a, c, '', (from, to) => c.fs.rename(from, to)),
  ln(args, c) {
    const { flags, rest } = options(args, 's');
    if (!flags.has('s')) throw new Error('only symbolic links (-s) are supported');
    if (rest.length !== 2) throw new Error('usage: ln -s target link');
    c.fs.symlink(rest[0], isDir(c.fs, rest[1]) ? join(rest[1], base(rest[0])) : rest[1]);
  },
  chmod: ([spec, ...files], c) => each(c, files, p => c.fs.chmod(p, newMode(spec, c.fs.get(p).node.mode))),
  help: (_, c) => c.out(Object.keys(c.commands).sort().join('  ') + '\n'),
};
