export default () => ({
  port: parseInt(process.env.PORT ?? '3000', 10),
  db: {
    host: process.env.DB_HOST ?? 'localhost',
    port: parseInt(process.env.DB_PORT ?? '5432', 10),
    username: process.env.DB_USER ?? 'vizforce',
    password: process.env.DB_PASSWORD ?? 'vizforce',
    database: process.env.DB_NAME ?? 'vizforce',
    synchronize: (process.env.DB_SYNCHRONIZE ?? 'true') === 'true',
  },
  storage: {
    driver: process.env.STORAGE_DRIVER ?? 'local',
    root: process.env.STORAGE_ROOT ?? './storage',
    s3: {
      bucket: process.env.STORAGE_S3_BUCKET ?? '',
      region: process.env.STORAGE_S3_REGION ?? 'us-east-1',
      prefix: process.env.STORAGE_S3_PREFIX ?? '',
      // For S3-compatible endpoints (e.g. MinIO); leave unset for real AWS S3.
      endpoint: process.env.STORAGE_S3_ENDPOINT || undefined,
      forcePathStyle: (process.env.STORAGE_S3_FORCE_PATH_STYLE ?? 'false') === 'true',
    },
  },
  auth: {
    // POC: all endpoints are currently open (no device/admin auth). Kept for later.
    adminApiKey: process.env.ADMIN_API_KEY ?? 'dev-admin-key',
  },
  account: {
    // POC: every ingested read is forced to this single fixed account_id.
    fixedId: process.env.FIXED_ACCOUNT_ID ?? 'POC-ACCOUNT',
  },
  sync: {
    maxBatchSize: parseInt(process.env.SYNC_MAX_BATCH ?? '50', 10),
    // Cap on total decompressed zip content per batch — bounds memory use against
    // a crafted zip with a small compressed size but huge decompressed payload.
    maxZipUncompressedBytes: parseInt(
      process.env.SYNC_MAX_ZIP_UNCOMPRESSED_BYTES ?? String(500 * 1024 * 1024),
      10,
    ),
  },
  readCollationSeparator: process.env.READ_COLLATION_SEPARATOR ?? '.',
  rateLimit: {
    ttlSeconds: parseInt(process.env.RATE_LIMIT_TTL_SECONDS ?? '60', 10),
    max: parseInt(process.env.RATE_LIMIT_MAX ?? '100', 10),
  },
});
