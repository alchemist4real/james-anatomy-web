import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

execSync('npm run build', { stdio: 'inherit' });

const distPlates = path.resolve('dist/assets/plates');
if (fs.existsSync(distPlates)) {
  fs.rmSync(distPlates, { recursive: true, force: true });
  console.log('Removed dist/assets/plates for lightweight multi-repo Vercel deployment.');
}
