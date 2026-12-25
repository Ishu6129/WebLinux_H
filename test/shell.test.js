import { VFS } from '../public/js/vfs.js';
import { createShell } from '../public/js/shell.js';

let out = '';
const run = createShell(new VFS(), t => { out += t; }, {
  confirm: () => false,
});
let failed = 0, total = 0;
const check = async (line, expected) => {
  out = ''; await run(line); total++;
  if (out !== expected) { failed++; console.log('FAIL', line, JSON.stringify(out)); }
};
await check('echo "a  b" \'$HOME\' \\*', 'a  b $HOME *\n');
await check('echo hi > f.txt; echo yo >> f.txt; cat < f.txt | wc -l', '2\n');
await check('cat nope 2>x', 'bash: redirects like 2> are not supported');
await check('false || echo no', 'bash: false: command not found' + 'no\n');
await check('cd /nope && echo bad; echo $?', 'cd: /nope: No such file or directory1\n');
await check('mkdir -p a/b && touch a/1.log a/2.log a/.h && echo a/*.log "a/*"', 'a/1.log a/2.log a/*\n');
await check('echo a/[!1].log a/?.log', 'a/2.log a/1.log a/2.log\n');
await check('cp -r a c && mv c d && ls d', '1.log\n2.log\nb\n');
await check('cp -r a a/b', 'cp: a: cannot copy into itself');
await check('chmod u-r f.txt; cat f.txt', 'cat: f.txt: Permission denied');
await check('export X="p q"; echo "$X" | head -n 1', 'p q\n');
await check('cd /tmp | pwd; pwd', '/home/user\n/home/user\n');
await check('rm -r a d; rm -f gone; ls', 'f.txt\nREADME.txt\n');
await check('echo |', 'bash: unexpected end of line');
await check('echo -e "b\\na\\nb" > s; sort s | uniq -c', '      1 a\n      2 b\n');
await check('grep -n b s', '1:b\n3:b\n');
await check('grep zz s || echo none', 'none\n');
await check('echo -e "b\\nc\\nb" > t; diff s t', '--- s\n+++ t\n@@ -1,3 +1,3 @@\n b\n-a\n+c\n b\n');
await check('mkdir p; cp s p; find p -type f | xargs wc -l', '3 p/s\n');
await check('gzip s && gunzip s.gz && cat s', 'b\na\nb\n');
await check("alias ll='ls -a'; cd /tmp; ll; cd", '');
await check('file s', 's: text\n');
await check('rm -i s; ls s', 's\n');
await check('echo one', 'one\n');
await check('!!', 'echo oneone\n');
await check('echo a &', 'bash: background jobs (&) are not supported');
console.log(`${total - failed}/${total} passed`);
if (failed) process.exitCode = 1;
