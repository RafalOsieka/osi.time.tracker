import { expect, it } from 'vitest';
import { requireDocker } from '../harness/guards';
import { provisionDatabase } from '../harness/database';
import { setupServer } from '../harness/setup-server';
import { apiLogin } from '../helpers/auth';
import { seedUser } from '../helpers/seed';
import { url } from '../helpers/url';

const describeUnknownAddress = requireDocker();

// A browser asks for HTML and gets the rendered not-found page; other clients get the error as
// JSON. Both answers go through different server paths, so both are checked.
const clients = [
  { name: 'a browser', accept: 'text/html' },
  { name: 'a JSON client', accept: 'application/json' },
];

describeUnknownAddress('addresses that match no page', async () => {
  const databaseUrl = await provisionDatabase();
  await setupServer({ databaseUrl });

  it.each(clients)('answer 404 to $name without a session', async ({ accept }) => {
    const response = await fetch(url('/no-such-page?x=1'), {
      headers: { accept },
      redirect: 'manual',
    });

    expect(response.status).toBe(404);
    expect(response.headers.get('location')).toBeNull();
  });

  it('answer 404 to a signed-in user', async () => {
    const user = await seedUser(databaseUrl);
    const { jar } = await apiLogin(user.email, user.password);

    const response = await fetch(url('/no-such-page'), {
      headers: { accept: 'text/html', cookie: jar.header() },
      redirect: 'manual',
    });

    expect(response.status).toBe(404);
  });

  it.each(['/', '/timer', '/sync/2026-01-05'])(
    'a private page at %s still redirects a visitor without a session to login',
    async (path) => {
      const response = await fetch(url(path), {
        headers: { accept: 'text/html' },
        redirect: 'manual',
      });

      expect(response.status).toBe(302);
      expect(response.headers.get('location')).toBe(`/login?redirect=${path}`);
    },
  );

  it('the login page sends a signed-in user to the Dashboard', async () => {
    const user = await seedUser(databaseUrl);
    const { jar } = await apiLogin(user.email, user.password);

    const response = await fetch(url('/login'), {
      headers: { accept: 'text/html', cookie: jar.header() },
      redirect: 'manual',
    });

    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('/');
  });
});
