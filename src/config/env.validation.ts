import * as Joi from 'joi';

/**
 * Validated at boot via ConfigModule({ validationSchema }) — a bad or missing
 * env var fails fast with a clear message instead of surfacing later as an
 * obscure runtime error (e.g. a silent 500 the first time storage.driver=s3
 * is hit with no bucket configured).
 */
export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'test', 'production').default('development'),
  PORT: Joi.number().port().default(3000),

  DB_HOST: Joi.string().required(),
  DB_PORT: Joi.number().port().default(5432),
  DB_USER: Joi.string().required(),
  DB_PASSWORD: Joi.string().required(),
  DB_NAME: Joi.string().required(),
  DB_SYNCHRONIZE: Joi.boolean().default(true),

  STORAGE_DRIVER: Joi.string().valid('local', 's3').default('local'),
  STORAGE_ROOT: Joi.string().default('./storage'),
  STORAGE_S3_BUCKET: Joi.string().when('STORAGE_DRIVER', {
    is: 's3',
    then: Joi.required(),
    otherwise: Joi.optional().allow(''),
  }),
  STORAGE_S3_REGION: Joi.string().default('us-east-1'),
  STORAGE_S3_PREFIX: Joi.string().optional().allow(''),
  STORAGE_S3_ENDPOINT: Joi.string().uri().optional().allow(''),
  STORAGE_S3_FORCE_PATH_STYLE: Joi.boolean().default(false),

  ADMIN_API_KEY: Joi.string().optional(),
  FIXED_ACCOUNT_ID: Joi.string().default('POC-ACCOUNT'),
  SYNC_MAX_BATCH: Joi.number().integer().positive().default(50),
  SYNC_MAX_ZIP_UNCOMPRESSED_BYTES: Joi.number()
    .integer()
    .positive()
    .default(500 * 1024 * 1024),
  READ_COLLATION_SEPARATOR: Joi.string().allow('').default('.'),

  RATE_LIMIT_TTL_SECONDS: Joi.number().integer().positive().default(60),
  RATE_LIMIT_MAX: Joi.number().integer().positive().default(100),
}).unknown(true);
