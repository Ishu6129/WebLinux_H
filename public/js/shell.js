import { parse, expand } from './parser.js';
import { commands as fileCommands } from './commands/files.js';
import { textCommands } from './commands/text.js';

import { systemCommands } from './commands/system.js';


export const commands = { ...fileCommands, ...textCommands, ...systemCommands };

export function createShell(fs, print, ui = {}, history = []) {
  const aliases = Object.create(null);
  const env = Object.assign(Object.create(null), { HOME: '/home/user', USER: 'user', '?': 0 });

  async function runCommand({ words, redirects }, stdin, piped) {
    env.PWD = fs.cwd;
    const first = words[0]?.every(p => p.text !== undefined && !p.quoted) && words[0].map(p => p.text).join('');
    if (first && first in aliases) {
      const list = parse(aliases[first]);
      if (list.length !== 1 || list[0].commands.length !== 1 || list[0].commands[0].redirects.length)
        throw new Error(`alias ${first}: only simple commands are supported`);
      words = [...list[0].commands[0].words, ...words.slice(1)];
    }
    const [name, ...args] = words.flatMap(w => expand(w, env, fs));
    let target = null, buffer = '';
    for (const r of redirects) {
      const files = expand(r.target, env, fs);
      if (files.length !== 1) throw new Error('ambiguous redirect');
      if (r.op === '<') stdin = fs.readFile(files[0]);
      else { fs.writeFile(files[0], '', r.op === '>>'); target = files[0]; }
    }
    if (name === undefined) return { status: 0, output: '' };
    const capture = piped || target !== null;
    const ctx = {
      fs, env, stdin, commands, ui, history, aliases,
      out: (text, cls) => { if (capture) buffer += text; else print(text, cls); },
      err: text => print(`${name}: ${text}`, 'error'),
    };
    let status = 127;
    if (!Object.hasOwn(commands, name)) print(`bash: ${name}: command not found`, 'error');
    else try { status = (await commands[name](args, ctx)) ?? 0; }
    catch (e) { ctx.err(e.message); status = 1; }
    if (target !== null) fs.writeFile(target, buffer, true);
    return { status, output: target === null ? buffer : '' };
  }

  return async function run(line) {
    const recall = /^!(!|\d+)\s*$/.exec(line);
    if (recall) {
      line = history[recall[1] === '!' ? history.length - 1 : recall[1] - 1];
      if (line === undefined) return print('bash: event not found', 'error');
      print(line);
    }
    if (line.trim()) history.push(line);
    if (history.length > 500) history.shift();
    try {
      let previous = ';';
      for (const { commands: pipeline, next } of parse(line)) {
        const skip = (previous === '&&' && env['?'] !== 0) || (previous === '||' && env['?'] === 0);
        previous = next;
        if (skip) continue;
        const cwd = fs.cwd;
        let stdin = '';
        for (const [i, cmd] of pipeline.entries()) {
          try {
            const result = await runCommand(cmd, stdin, i < pipeline.length - 1);
            stdin = result.output; env['?'] = result.status;
          } catch (e) { print(`bash: ${e.message}`, 'error'); stdin = ''; env['?'] = 1; }
          if (pipeline.length > 1) fs.cwd = cwd; // pipeline parts act like subshells
        }
      }
    } catch (e) { print(`bash: ${e.message}`, 'error'); env['?'] = 2; }
    return env['?'];
  };
}
