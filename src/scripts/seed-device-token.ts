/**
 * Enrol a device and print a one-time plaintext token.
 * Usage: npm run seed:token -- <device_id> [label]
 */
import 'reflect-metadata';
import { config as loadEnv } from 'dotenv';
import { DataSource } from 'typeorm';
import { DeviceToken } from '../auth/device-token.entity';
import { createHash, randomBytes } from 'crypto';

loadEnv();

// Standalone connection for this one-off CLI script — the app itself (via
// DatabaseModule) already creates/updates the schema on boot (synchronize),
// so this only needs to connect, not sync anything.
const dataSource = new DataSource({
  type: 'postgres',
  host: process.env.DB_HOST ?? 'localhost',
  port: parseInt(process.env.DB_PORT ?? '5432', 10),
  username: process.env.DB_USER ?? 'vizforce',
  password: process.env.DB_PASSWORD ?? 'vizforce',
  database: process.env.DB_NAME ?? 'vizforce',
  entities: [DeviceToken],
});

async function main() {
  const device_id = process.argv[2];
  const label = process.argv[3] ?? null;
  if (!device_id) {
    console.error('usage: npm run seed:token -- <device_id> [label]');
    process.exit(1);
  }

  await dataSource.initialize();
  const repo = dataSource.getRepository(DeviceToken);

  const token = randomBytes(32).toString('hex');
  const record = repo.create({
    token_hash: createHash('sha256').update(token).digest('hex'),
    device_id,
    label,
    revoked_at: null,
  });
  await repo.save(record);

  console.log('Device enrolled. Store this token on-device (Android Keystore):');
  console.log(`  device_id : ${device_id}`);
  console.log(`  token     : ${token}`);
  await dataSource.destroy();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
