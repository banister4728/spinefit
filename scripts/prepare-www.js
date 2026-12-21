const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const WWW = path.join(ROOT, 'www');
const FILES = [
  'index.html',
  'styles.css',
  'movekit-db.js',
  'fedb-data.js',
  'data.js',
  'app.js',
  'manifest.json',
  'icon-192.png',
  'icon-512.png',
  'icon.svg'
];

fs.rmSync(WWW, { recursive: true, force: true });
fs.mkdirSync(WWW, { recursive: true });
for (const file of FILES) {
  fs.copyFileSync(path.join(ROOT, file), path.join(WWW, file));
}

const mediaSrc = path.join(ROOT, 'exercise-media');
const mediaDst = path.join(WWW, 'exercise-media');
if (fs.existsSync(mediaSrc)) {
  fs.cpSync(mediaSrc, mediaDst, { recursive: true });
  const count = fs.readdirSync(mediaDst).length;
  console.log(`Prepared www/ with ${FILES.length} files + ${count} offline exercise photos.`);
} else {
  console.log(`Prepared www/ with ${FILES.length} files.`);
}
