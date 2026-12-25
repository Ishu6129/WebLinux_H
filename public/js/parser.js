export class ParseError extends Error {}

// Tokens: { op } or { word: [{ text, quoted } | { name, quoted }] }
function tokenize(line) {
  const tokens = [];
  let word = null, i = 0;
  const add = part => (word ??= []).push(part);
  const end = () => { if (word) tokens.push({ word }); word = null; };
  const variable = quoted => {
    const m = /^\$(\{(\w+)\}|(\w+|\?))/.exec(line.slice(i));
    if (m) { add({ name: m[2] ?? m[3], quoted }); i += m[0].length; }
    else { add({ text: '$', quoted }); i++; }
  };
  while (i < line.length) {
    const c = line[i];
    if (/\s/.test(c)) { end(); i++; }
    else if (c === '#' && !word) break;
    else if ('|&;<>'.includes(c)) {
      if (c === '>' && word?.every(p => !p.quoted && /^\d+$/.test(p.text)))
        throw new ParseError('redirects like 2> are not supported');
      end();
      const two = line.slice(i, i + 2);
      const op = ['||', '&&', '>>'].includes(two) ? two : c;
      if (op === '&') throw new ParseError('background jobs (&) are not supported');
      tokens.push({ op }); i += op.length;
    } else if (c === '\\') { add({ text: line[i + 1] ?? '', quoted: true }); i += 2; }
    else if (c === "'") {
      const close = line.indexOf("'", i + 1);
      if (close < 0) throw new ParseError('unclosed single quote');
      add({ text: line.slice(i + 1, close), quoted: true }); i = close + 1;
    } else if (c === '"') {
      add({ text: '', quoted: true }); i++;
      while (line[i] !== '"') {
        if (i >= line.length) throw new ParseError('unclosed double quote');
        if (line[i] === '\\' && '"\\$'.includes(line[i + 1])) { add({ text: line[i + 1], quoted: true }); i += 2; }
        else if (line[i] === '$') variable(true);
        else add({ text: line[i++], quoted: true });
      }
      i++;
    } else if (c === '$') variable(false);
    else { add({ text: c, quoted: false }); i++; }
  }
  end();
  return tokens;
}

// Returns [{ commands: [{ words, redirects }], next }]
export function parse(line) {
  const list = [];
  const empty = () => ({ words: [], redirects: [] });
  const blank = c => !c.words.length && !c.redirects.length;
  let commands = [], cmd = empty();
  const tokens = tokenize(line);
  for (let i = 0; i < tokens.length; i++) {
    const { op, word } = tokens[i];
    if (word) cmd.words.push(word);
    else if ('<>>'.includes(op)) {
      const target = tokens[++i]?.word;
      if (!target) throw new ParseError(`missing file after ${op}`);
      cmd.redirects.push({ op, target });
    } else {
      if (blank(cmd)) throw new ParseError(`syntax error near ${op}`);
      commands.push(cmd); cmd = empty();
      if (op !== '|') { list.push({ commands, next: op }); commands = []; }
    }
  }
  if (!blank(cmd)) { commands.push(cmd); list.push({ commands, next: ';' }); }
  else if (commands.length || ['&&', '||'].includes(list.at(-1)?.next))
    throw new ParseError('unexpected end of line');
  return list;
}

const escape = c => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function toRegex(chars) {
  let out = '';
  for (let i = 0; i < chars.length; i++) {
    const { c, q } = chars[i];
    const close = !q && c === '[' ? chars.findIndex((x, j) => j > i + 1 && x.c === ']' && !x.q) : -1;
    if (close > 0) {
      const body = chars.slice(i + 1, close).map(x => x.c).join('')
        .replace(/[\\\]^[]/g, m => (m === '^' ? m : '\\' + m)).replace(/^!/, '^');
      out += `[${body}]`; i = close;
    } else out += !q && c === '*' ? '.*' : !q && c === '?' ? '.' : escape(c);
  }
  try { return new RegExp(`^${out}$`); } catch { return null; }
}

function glob(chars, fs) {
  const text = chars.map(x => x.c).join('');
  if (!chars.some(x => !x.q && '*?['.includes(x.c))) return [text];
  const segments = [[]];
  for (const x of chars) x.c === '/' ? segments.push([]) : segments.at(-1).push(x);
  let paths = [''];
  segments.forEach((seg, n) => {
    const slash = n ? '/' : '';
    const literal = seg.map(x => x.c).join('');
    paths = paths.flatMap(base => {
      if (!seg.some(x => !x.q && '*?['.includes(x.c))) return [base + slash + literal];
      const re = toRegex(seg);
      try {
        return fs.readdir(n ? base || '/' : '.')
          .filter(f => re?.test(f.name) && (literal.startsWith('.') || !f.name.startsWith('.')))
          .map(f => base + slash + f.name);
      } catch { return []; }
    });
  });
  const found = paths.filter(p => { try { return fs.lookup(p, false).node; } catch { return false; } });
  return found.length ? found : [text];
}

// Variables, then word splitting, then globbing. Quoted text skips the last two.
export function expand(word, env, fs) {
  const fields = [];
  let field = null;
  const push = (text, q) => { field ??= []; for (const c of text) field.push({ c, q }); };
  word.forEach((part, i) => {
    if (part.name !== undefined) {
      const value = Object.hasOwn(env, part.name) ? String(env[part.name]) : '';
      if (part.quoted) return push(value, true);
      value.split(/(\s+)/).forEach((bit, j) => {
        if (j % 2) { if (field) fields.push(field); field = null; }
        else if (bit) push(bit, false);
      });
    } else if (i === 0 && !part.quoted && part.text === '~' && (word.length === 1 || word[1].text === '/'))
      push(env.HOME, true);
    else push(part.text, part.quoted);
  });
  if (field) fields.push(field);
  return fields.flatMap(f => glob(f, fs));
}
