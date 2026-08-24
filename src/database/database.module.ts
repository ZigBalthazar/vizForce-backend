import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ReadEntity } from '../reads/read.entity';
import { DeviceToken } from '../auth/device-token.entity';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        host: config.get<string>('db.host'),
        port: config.get<number>('db.port'),
        username: config.get<string>('db.username'),
        password: config.get<string>('db.password'),
        database: config.get<string>('db.database'),
        entities: [ReadEntity, DeviceToken],
        // Schema is derived straight from the entities on every boot — no
        // migration files to generate/run/keep in sync. Fine for this app's
        // current stage; revisit if the schema needs reviewable, versioned
        // changes later (TypeORM migrations, re-added the same way as before).
        synchronize: config.get<boolean>('db.synchronize'),
      }),
    }),
  ],
})
export class DatabaseModule {}
