import fs from 'node:fs';
import path from 'node:path';

const user = process.argv[2];
const branch = process.argv[3] || 'main';
const mountsPath = path.resolve('public/assets/mounts.json');

if (!user) {
  console.error('Usage: node scripts/configure_mounts.mjs <github-username> [branch]');
  process.exit(1);
}

const cfg = JSON.parse(fs.readFileSync(mountsPath, 'utf8'));
cfg.mode = 'mounted-cdn';
for (const [mountId, info] of Object.entries(cfg.mounts)) {
  const repoName = `james-anatomy-${mountId}`;
  info.cdnBaseUrl = `https://cdn.jsdelivr.net/gh/${user}/${repoName}@${branch}/plates/`;
}
fs.writeFileSync(mountsPath, JSON.stringify(cfg, null, 2));
console.log(`Updated ${mountsPath} to mounted-cdn for GitHub user "${user}" (@${branch}):`);
for (const [mountId, info] of Object.entries(cfg.mounts)) {
  console.log(`  - ${mountId}: ${info.cdnBaseUrl}`);
}
