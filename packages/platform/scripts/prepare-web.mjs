import { copyFile, mkdir } from 'node:fs/promises';

const sourceRoot = new URL('../../../', import.meta.url);
const compatibilityRoot = new URL('../public/compat/', import.meta.url);
const sharedFiles = [
  'engine.js', 'career.js', 'international.js', 'auction.js', 'online.js', 'match-centre-data.js', 'competition-stats.js', 'league-ui.js',
  'app.js', 'styles.css', 'league.css', 'matchday.jpg',
];

await mkdir(compatibilityRoot, { recursive: true });
await Promise.all(sharedFiles.map(file => copyFile(new URL(file, sourceRoot), new URL(file, compatibilityRoot))));
