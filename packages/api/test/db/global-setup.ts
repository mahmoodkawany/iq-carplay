import type { TestProject } from 'vitest/node';
// @ts-expect-error — plain JS module (also runnable directly with node)
import { startTestDatabase } from './pg-server.mjs';

declare module 'vitest' {
  export interface ProvidedContext {
    dbUrl: string;
  }
}

export default async function setup(project: TestProject) {
  const db = await startTestDatabase({ port: 54329 });
  project.provide('dbUrl', db.url);
  return async () => {
    await db.stop();
  };
}
