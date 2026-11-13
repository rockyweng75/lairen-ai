import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { runMigrations } from '../src/db/migrate';

export const TEST_DB = process.env.TEST_DATABASE_URL ?? 'postgresql://home:home@localhost:5432/home_inventory_test';

export async function resetDatabase() {
  const pool = new Pool({ connectionString: TEST_DB });
  await pool.query('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  await pool.end();
  await runMigrations(TEST_DB);
}

export async function createApp(): Promise<{ app: INestApplication; url: string }> {
  process.env.DATABASE_URL = TEST_DB;
  process.env.JWT_SECRET = 'test-secret';
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = configureApp(mod.createNestApplication());
  await app.listen(0, '127.0.0.1');
  return { app, url: await app.getUrl() };
}

let seq = 0;
export async function register(app: INestApplication, displayName = '使用者') {
  seq += 1;
  const res = await request(app.getHttpServer())
    .post('/auth/register')
    .send({ email: `user${seq}-${Date.now()}@example.com`, password: 'password123', displayName })
    .expect(201);
  return res.body as { accessToken: string; refreshToken: string; user: { id: string; email: string } };
}

export const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
