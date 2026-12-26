import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function exportOnlineFiles(destination, { rooms, leagues }) {
  await mkdir(destination, { mode: 0o700 });
  const incomplete = join(destination, '.export-in-progress');
  await writeFile(incomplete, '', { flag: 'wx', mode: 0o600 });
  const leagueDirectory = join(destination, 'leagues');
  await mkdir(leagueDirectory, { mode: 0o700 });
  for (const [directory, snapshots] of [[destination, rooms], [leagueDirectory, leagues]]) {
    for (const [code, snapshot] of snapshots) {
      await writeFile(join(directory, `${code}.json`), JSON.stringify(snapshot), { flag: 'wx', mode: 0o600 });
    }
  }
  await unlink(incomplete);
}
