import { VFS } from '../public/js/vfs.js';

export function runTests() {
  const fs = new VFS();
  let passed = 0;
  const ok = (cond, msg) => { if (!cond) throw new Error(`FAIL: ${msg}`); passed++; };
  const throws = (fn, text) => {
    try { fn(); } catch (e) { return ok(e.message.includes(text), `${text}, got ${e.message}`); }
    ok(false, `expected ${text}`);
  };

  ok(fs.cwd === '/home/user', 'starts in home');
  fs.writeFile('a.txt', 'hi\n'); fs.writeFile('a.txt', 'yo\n', true);
  ok(fs.readFile('~/a.txt') === 'hi\nyo\n', 'write and append');
  fs.mkdir('d'); fs.symlink('/tmp', 'd/t'); fs.chdir('d/t/..');
  ok(fs.cwd === '/', '.. applies after symlink');
  fs.chdir('~');
  throws(() => fs.writeFile('/etc/hostname', 'x'), 'Permission denied');
  throws(() => fs.remove('d'), 'not empty');
  throws(() => fs.rename('d', 'd/sub'), 'into itself');
  fs.writeFile('__proto__', 'safe');
  ok(VFS.from(JSON.parse(JSON.stringify(fs.root))).readFile('__proto__') === 'safe', 'serialized filesystem round trip');
  fs.symlink('loop', 'loop');
  throws(() => fs.readFile('loop'), 'symbolic links');
  return `${passed} tests passed`;
}

console.log(runTests());
