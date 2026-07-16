import { runSync } from './client.js';
import { migrate } from '../db/index.js';

migrate();
const force = process.argv.includes('--force');
runSync(force)
  .then((r) => {
    console.log('Sync result:', r);
    process.exit(0);
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
