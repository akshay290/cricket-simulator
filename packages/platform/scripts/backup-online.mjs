import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const [input, output] = process.argv.slice(2);
if (!input || !output) throw new Error('Pass the existing data directory and a new backup directory.');
const source = resolve(input);
const backup = resolve(output);
if (!(await stat(source)).isDirectory()) throw new Error('The existing data directory was not found.');
const backupData = join(backup, 'online-data');
const snapshotName = /^[A-F0-9]{10}\.json$/;
const sha256 = data => createHash('sha256').update(data).digest('hex');

async function readSnapshots() {
  const entries = [];
  for (const kind of ['room', 'league']) {
    const directory = kind === 'league' ? join(source, 'leagues') : source;
    let files;
    try {
      files = await readdir(directory, { withFileTypes: true });
    } catch (error) {
      if (kind === 'league' && error.code === 'ENOENT') continue;
      throw error;
    }
    for (const file of files.filter(item => item.isFile() && snapshotName.test(item.name))) {
      const bytes = await readFile(join(directory, file.name));
      const snapshot = JSON.parse(bytes);
      if (snapshot.code !== file.name.slice(0, -5) || !Number.isSafeInteger(snapshot.revision)) {
        throw new Error(`Invalid ${kind} snapshot ${file.name}.`);
      }
      if (kind === 'league' && (!snapshot.league?.members || !snapshot.credentials)) {
        throw new Error(`Invalid league data in ${file.name}.`);
      }
      entries.push({ kind, name: file.name, bytes, hash: sha256(bytes) });
    }
  }
  return entries.sort((first, second) => `${first.kind}/${first.name}`.localeCompare(`${second.kind}/${second.name}`));
}

const initial = await readSnapshots();
await mkdir(backup, { mode: 0o700 });
await mkdir(backupData, { mode: 0o700 });
await mkdir(join(backupData, 'leagues'), { mode: 0o700 });
for (const entry of initial) {
  const destination = entry.kind === 'league' ? join(backupData, 'leagues', entry.name) : join(backupData, entry.name);
  await writeFile(destination, entry.bytes, { flag: 'wx', mode: 0o600 });
  if (sha256(await readFile(destination)) !== entry.hash) throw new Error('A copied snapshot did not match its source.');
}
const current = await readSnapshots();
const manifest = entries => entries.map(({ kind, name, hash }) => ({ kind, name, sha256: hash }));
if (JSON.stringify(manifest(initial)) !== JSON.stringify(manifest(current))) {
  throw new Error('The source changed during backup. Retry into a new directory.');
}
const rooms = initial.filter(entry => entry.kind === 'room').length;
const leagues = initial.length - rooms;
await writeFile(join(backup, 'manifest.json'), JSON.stringify({
  source, createdAt: new Date().toISOString(), rooms, leagues, files: manifest(initial),
}, null, 2), { flag: 'wx', mode: 0o600 });
console.log(JSON.stringify({ backup, data: backupData, rooms, leagues }));
