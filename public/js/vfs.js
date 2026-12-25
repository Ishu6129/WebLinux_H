export const MAX_BYTES = 50 * 1024 * 1024;
const HOME = '/home/user';
const size = s => new TextEncoder().encode(s).length;
export class FsError extends Error {}
const fail = (path, msg) => { throw new FsError(`${path}: ${msg}`); };

function node(type, name, { mode, owner = 'root', content = '' } = {}) {
  const n = { type, name, owner, group: owner, mtime: Date.now(),
    mode: mode ?? (type === 'dir' ? 0o755 : type === 'symlink' ? 0o777 : 0o644) };
  if (type === 'dir') n.children = Object.create(null); // no prototype: any filename is safe
  else n.content = content;
  return n;
}

// Rebuilds and validates a tree from IndexedDB or an imported file.
function revive(raw, name = '') {
  if (!raw || !['dir', 'file', 'symlink'].includes(raw.type) || !Number.isInteger(raw.mode))
    throw new FsError('invalid filesystem data');
  const n = node(raw.type, name, { mode: raw.mode & 0o7777, owner: String(raw.owner) });
  n.group = String(raw.group);
  n.mtime = Number(raw.mtime) || Date.now();
  if (n.type !== 'dir') n.content = String(raw.content ?? '');
  else for (const [key, child] of Object.entries(raw.children ?? {})) {
    if (!key || key === '.' || key === '..' || key.includes('/')) throw new FsError('invalid file name');
    n.children[key] = revive(child, key);
  }
  return n;
}

const bytes = n => n.type === 'dir'
  ? Object.values(n.children).reduce((sum, c) => sum + bytes(c), 0)
  : size(n.content);

export class VFS {
  constructor(root) {
    this.root = root ?? node('dir', '');
    this.user = 'user';
    this.cwd = '/';
    if (!root) this.#defaults();
    try { this.chdir(HOME); } catch { this.cwd = '/'; }
  }

  static from(data) {
    const root = revive(data);
    if (root.type !== 'dir') throw new FsError('root must be a directory');
    if (bytes(root) > MAX_BYTES) throw new FsError('filesystem exceeds 50 MB');
    return new VFS(root);
  }

  #defaults() {
    this.user = 'root';
    for (const d of ['/home', HOME, '/etc', '/tmp', '/var', '/var/log', '/usr', '/usr/bin', '/bin']) this.mkdir(d);
    this.writeFile('/etc/hostname', 'browser-linux\n');
    this.writeFile(`${HOME}/README.txt`, 'Welcome to browser-linux. Files stay in this browser.\n');
    this.chmod('/tmp', 0o1777);
    this.chown(HOME, 'user', 'user');
    this.chown(`${HOME}/README.txt`, 'user', 'user');
    this.user = 'user';
  }

  can(n, bit) { // bit: 4 read, 2 write, 1 execute
    if (this.user === 'root') return true;
    const shift = n.owner === this.user ? 6 : n.group === this.user ? 3 : 0;
    return ((n.mode >> shift) & bit) !== 0;
  }

  // Walks the path one part at a time so ".." is applied after symlinks are followed.
  lookup(path, follow = true) {
    if (path === '') fail("''", 'No such file or directory');
    const expanded = path === '~' || path.startsWith('~/') ? HOME + path.slice(1) : path;
    const full = expanded.startsWith('/') ? expanded : `${this.cwd}/${expanded}`;
    const parts = full.split('/').filter(Boolean);
    const stack = [this.root];
    let links = 0;
    while (parts.length) {
      const name = parts.shift();
      const dir = stack.at(-1);
      if (dir.type !== 'dir') fail(path, 'Not a directory');
      if (!this.can(dir, 1)) fail(path, 'Permission denied');
      if (name === '.') continue;
      if (name === '..') { if (stack.length > 1) stack.pop(); continue; }
      const next = dir.children[name];
      if (!next) {
        if (parts.length) fail(path, 'No such file or directory');
        return { node: null, parent: dir, name, path: this.#join(stack, name) };
      }
      if (next.type === 'symlink' && (follow || parts.length)) {
        if (++links > 40) fail(path, 'Too many levels of symbolic links');
        if (next.content.startsWith('/')) stack.length = 1;
        parts.unshift(...next.content.split('/').filter(Boolean));
        continue;
      }
      stack.push(next);
    }
    if (path.endsWith('/') && stack.at(-1).type !== 'dir') fail(path, 'Not a directory');
    return { node: stack.at(-1), parent: stack.at(-2) ?? null, name: stack.at(-1).name, path: this.#join(stack) };
  }

  #join(stack, extra) {
    const names = stack.slice(1).map(n => n.name);
    if (extra) names.push(extra);
    return '/' + names.join('/');
  }

  get(path, follow = true) {
    const found = this.lookup(path, follow);
    return found.node ? found : fail(path, 'No such file or directory');
  }

  #add(path, type, content = '') {
    const { node: existing, parent, name } = this.lookup(path, false);
    if (existing) fail(path, 'File exists');
    if (!this.can(parent, 2)) fail(path, 'Permission denied');
    this.#checkSpace(size(content), path);
    parent.children[name] = node(type, name, { owner: this.user, content });
    parent.mtime = Date.now();
  }

  #checkSpace(extra, path) {
    if (extra > 0 && bytes(this.root) + extra > MAX_BYTES) fail(path, 'No space left on device');
  }

  mkdir(path) { this.#add(path, 'dir'); }
  symlink(target, path) { this.#add(path, 'symlink', target); }

  writeFile(path, data, append = false) {
    const { node: n } = this.lookup(path);
    if (!n) return this.#add(path, 'file', data);
    if (n.type === 'dir') fail(path, 'Is a directory');
    if (!this.can(n, 2)) fail(path, 'Permission denied');
    const next = append ? n.content + data : data;
    this.#checkSpace(size(next) - size(n.content), path);
    n.content = next;
    n.mtime = Date.now();
  }

  readFile(path) {
    const { node: n } = this.get(path);
    if (n.type === 'dir') fail(path, 'Is a directory');
    if (!this.can(n, 4)) fail(path, 'Permission denied');
    return n.content;
  }

  readdir(path = '.') {
    const { node: n } = this.get(path);
    if (n.type !== 'dir') fail(path, 'Not a directory');
    if (!this.can(n, 4)) fail(path, 'Permission denied');
    return Object.values(n.children).sort((a, b) => a.name.localeCompare(b.name));
  }

  chdir(path) {
    const found = this.get(path);
    if (found.node.type !== 'dir') fail(path, 'Not a directory');
    if (!this.can(found.node, 1)) fail(path, 'Permission denied');
    this.cwd = found.path;
  }

  #checkUnlink(found, path) {
    const { node: n, parent } = found;
    if (!parent || this.cwd === found.path || this.cwd.startsWith(found.path + '/'))
      fail(path, 'Device or resource busy');
    const sticky = (parent.mode & 0o1000) && this.user !== 'root'
      && n.owner !== this.user && parent.owner !== this.user;
    if (!this.can(parent, 2) || sticky) fail(path, 'Permission denied');
  }

  remove(path, recursive = false) {
    const found = this.get(path, false);
    this.#checkUnlink(found, path);
    const check = n => {
      if (n.type !== 'dir' || !Object.keys(n.children).length) return;
      if (!recursive) fail(path, 'Directory not empty');
      if (!this.can(n, 7)) fail(path, 'Permission denied');
      Object.values(n.children).forEach(check);
    };
    check(found.node);
    delete found.parent.children[found.name];
    found.parent.mtime = Date.now();
  }

  rename(from, to) {
    const src = this.get(from, false);
    this.#checkUnlink(src, from);
    let dst = this.lookup(to);
    if (dst.node?.type === 'dir') dst = this.lookup(`${dst.path}/${src.name}`, false);
    if (dst.path === src.path) return;
    if (dst.path.startsWith(src.path + '/')) fail(to, 'Cannot move a directory into itself');
    if (dst.node?.type === 'dir' || (dst.node && src.node.type === 'dir')) fail(to, 'File exists');
    if (!this.can(dst.parent, 2)) fail(to, 'Permission denied');
    delete src.parent.children[src.name];
    src.node.name = dst.name;
    dst.parent.children[dst.name] = src.node;
    src.parent.mtime = dst.parent.mtime = Date.now();
  }

  chmod(path, mode) {
    const { node: n } = this.get(path);
    if (this.user !== 'root' && n.owner !== this.user) fail(path, 'Operation not permitted');
    n.mode = mode & 0o7777;
  }

  chown(path, owner, group) {
    const { node: n } = this.get(path);
    if (this.user !== 'root') fail(path, 'Operation not permitted');
    n.owner = owner;
    if (group) n.group = group;
  }
}
