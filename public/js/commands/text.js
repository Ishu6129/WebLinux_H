import { toRegex } from '../parser.js';
import { options, each, readInputs, join, base, exists } from './files.js';

const linesOf = t => t.match(/[^\n]*\n|[^\n]+/g) ?? [];
const strip = l => l.replace(/\n$/, '');

function walk(fs, path, fn, max = Infinity, depth = 0) {
  const { node } = fs.lookup(path, false);
  if (!node) throw new Error(`${path}: No such file or directory`);
  fn(path, node, depth);
  if (node.type === 'dir' && depth < max)
    for (const child of fs.readdir(path)) walk(fs, join(path, child.name), fn, max, depth + 1);
}

function grep(args, c) {
  const { flags, rest } = options(args, 'irnvc');
  const [pattern, ...targets] = rest;
  if (pattern === undefined) { c.err('usage: grep [-irnvc] pattern [file...]'); return 2; }
  const re = new RegExp(pattern, flags.has('i') ? 'i' : '');
  let files = targets, failed = false, found = false;
  if (flags.has('r')) {
    files = [];
    for (const t of targets.length ? targets : ['.'])
      walk(c.fs, t, (p, n) => { if (n.type === 'file') files.push(p); });
    if (!files.length) return 1;
  }
  failed = readInputs(c, files, (text, name) => {
    const prefix = name && (flags.has('r') || files.length > 1) ? `${name}:` : '';
    let count = 0;
    linesOf(text).map(strip).forEach((line, i) => {
      if (re.test(line) === flags.has('v')) return;
      count++; found = true;
      if (!flags.has('c')) c.out(`${prefix}${flags.has('n') ? `${i + 1}:` : ''}${line}\n`);
    });
    if (flags.has('c')) c.out(`${prefix}${count}\n`);
  }) !== 0;
  return failed ? 2 : found ? 0 : 1;
}

function find(args, c) {
  const paths = [], tests = [];
  let max = Infinity;
  while (args.length && !args[0].startsWith('-')) paths.push(args.shift());
  while (args.length) {
    const [flag, value] = args.splice(0, 2);
    if (value === undefined) throw new Error(`missing argument to ${flag}`);
    if (flag === '-name') {
      const re = toRegex([...value].map(ch => ({ c: ch, q: false })));
      tests.push(path => re?.test(base(path) || path));
    } else if (flag === '-type' && ['f', 'd', 'l'].includes(value))
      tests.push((_, n) => n.type[0] === (value === 'l' ? 's' : value));
    else if (flag === '-maxdepth' && /^\d+$/.test(value)) max = Number(value);
    else throw new Error(`invalid expression: ${flag} ${value}`);
  }
  return each(c, paths.length ? paths : ['.'], start =>
    walk(c.fs, start, (p, n) => { if (tests.every(t => t(p, n))) c.out(p + '\n'); }, max));
}

function sort(args, c) {
  const { flags, rest } = options(args, 'rnu');
  let all = [];
  const status = readInputs(c, rest, text => { all = all.concat(linesOf(text).map(strip)); });
  const num = s => parseFloat(s) || 0;
  const compare = flags.has('n') ? (a, b) => num(a) - num(b) : (a, b) => a.localeCompare(b);
  all.sort((a, b) => compare(a, b) || a.localeCompare(b));
  if (flags.has('u')) all = all.filter((l, i) => !i || compare(l, all[i - 1]) !== 0);
  if (flags.has('r')) all.reverse();
  c.out(all.map(l => l + '\n').join(''));
  return status;
}

function uniq(args, c) {
  const { flags, rest } = options(args, 'cd');
  return readInputs(c, rest.slice(0, 1), text => {
    const groups = [];
    for (const line of linesOf(text).map(strip))
      if (groups.at(-1)?.line === line) groups.at(-1).n++; else groups.push({ line, n: 1 });
    for (const { line, n } of groups)
      if (!flags.has('d') || n > 1) c.out(`${flags.has('c') ? `${String(n).padStart(7)} ` : ''}${line}\n`);
  });
}

function diff(args, c) {
  const { rest } = options(args, 'u');
  if (rest.length !== 2) { c.err('usage: diff file1 file2'); return 2; }
  const [a, b] = rest.map(f => linesOf(f === '-' ? c.stdin : c.fs.readFile(f)));
  if ((a.length + 1) * (b.length + 1) > 4e6) { c.err('files too large to compare'); return 2; }
  const lcs = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const ops = [];
  for (let i = 0, j = 0; i < a.length || j < b.length;) {
    const at = { i, j };
    if (i < a.length && j < b.length && a[i] === b[j]) { ops.push({ ...at, tag: ' ', line: a[i] }); i++; j++; }
    else if (i < a.length && (j === b.length || lcs[i + 1][j] >= lcs[i][j + 1])) ops.push({ ...at, tag: '-', line: a[i++] });
    else ops.push({ ...at, tag: '+', line: b[j++] });
  }
  const changes = ops.flatMap((o, k) => (o.tag === ' ' ? [] : [k]));
  if (!changes.length) return 0;
  c.out(`--- ${rest[0]}\n+++ ${rest[1]}\n`);
  for (let k = 0; k < changes.length;) {
    const start = Math.max(changes[k] - 3, 0);
    let end = changes[k];
    while (k < changes.length && changes[k] - end <= 7) end = changes[k++];
    const hunk = ops.slice(start, end + 4);
    const range = (pos, skip) => {
      const n = hunk.filter(o => o.tag !== skip).length;
      return `${n ? pos + 1 : pos},${n}`;
    };
    c.out(`@@ -${range(hunk[0].i, '+')} +${range(hunk[0].j, '-')} @@\n`);
    for (const o of hunk) c.out(o.tag + o.line + (o.line.endsWith('\n') ? '' : '\n\\ No newline at end of file\n'));
  }
  return 1;
}

// Compressed data is kept as one character per byte.
const pipe = async (blob, stream) => new Uint8Array(await new Response(blob.stream().pipeThrough(stream)).arrayBuffer());
async function zip(text) {
  const bytes = await pipe(new Blob([text]), new CompressionStream('gzip'));
  let out = '';
  for (const b of bytes) out += String.fromCharCode(b);
  return out;
}
async function unzip(data) {
  try {
    const bytes = Uint8Array.from(data, ch => ch.charCodeAt(0));
    return new TextDecoder().decode(await pipe(new Blob([bytes]), new DecompressionStream('gzip')));
  } catch { throw new Error('not in gzip format'); }
}

const compressor = unpack => async (args, c) => {
  if (!args.length) throw new Error('missing file operand');
  let status = 0;
  for (const file of args) try {
    if (unpack && !file.endsWith('.gz')) throw new Error(`${file}: unknown suffix`);
    const target = unpack ? file.slice(0, -3) : `${file}.gz`;
    if (exists(c.fs, target)) throw new Error(`${target}: already exists`);
    const data = c.fs.readFile(file);
    c.fs.writeFile(target, await (unpack ? unzip : zip)(data));
    c.fs.remove(file);
  } catch (e) { c.err(e.message); status = 1; }
  return status;
};

function xargs(args, c) {
  const [name = 'echo', ...fixed] = args;
  if (!Object.hasOwn(c.commands, name)) throw new Error(`${name}: command not found`);
  const items = c.stdin.split(/\s+/).filter(Boolean);
  return c.commands[name]([...fixed, ...items], { ...c, stdin: '' });
}

export const textCommands = { grep, find, sort, uniq, diff, gzip: compressor(false), gunzip: compressor(true), xargs };
