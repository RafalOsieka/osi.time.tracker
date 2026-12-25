import { createRequire } from 'node:module';

/** The part of `@adonisjs/hash` that tests use. The package is reachable only through `nuxt-auth-utils`, so it has no importable types. */
export interface PasswordHasher {
  make(value: string): Promise<string>;
  verify(hash: string, value: string): Promise<boolean>;
}

/** Every option has a default. */
interface ScryptOptions {
  cost?: number;
}

/** Builds the scrypt hasher `nuxt-auth-utils` hashes passwords with. */
export async function createPasswordHasher(): Promise<PasswordHasher> {
  const requireModule = createRequire(import.meta.resolve('nuxt-auth-utils'));
  const modulePath = (id: string) => 'file:///' + requireModule.resolve(id).replaceAll('\\', '/');
  const hashModule: { Hash: new (driver: PasswordHasher) => PasswordHasher } = await import(
    modulePath('@adonisjs/hash')
  );
  const scryptModule: { Scrypt: new (options: ScryptOptions) => PasswordHasher } = await import(
    modulePath('@adonisjs/hash/drivers/scrypt')
  );
  return new hashModule.Hash(new scryptModule.Scrypt({}));
}
