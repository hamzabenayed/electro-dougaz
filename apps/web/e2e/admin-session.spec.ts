import { expect, test } from '@playwright/test';

test('persistent login survives a new browser context and logout revokes it', async ({
  browser,
  page,
  context
}) => {
  await page.goto('/admin/connexion');
  await page.getByLabel('Adresse e-mail').fill('session@fixture.invalid');
  await page.getByLabel('Mot de passe', { exact: true }).fill('Fixture-Only-Password!');
  await page.getByRole('checkbox', { name: /Rester connecté/ }).check();
  const loginResponse = page.waitForResponse('**/api/admin/auth/login');
  await page.getByRole('button', { name: /Accéder au tableau de bord/ }).click();
  const response = await loginResponse;
  expect(response.ok()).toBe(true);
  expect(await response.json()).not.toHaveProperty('token');
  await expect(page).toHaveURL(/tableau-de-bord/);
  const state = await context.storageState();
  const cookie = state.cookies.find((item) => item.name === '__Host-electro-admin-session');
  expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Strict', path: '/' });
  expect(cookie!.expires).toBeGreaterThan(Date.now() / 1000 + 29 * 86400);
  expect(await page.evaluate(() => document.cookie)).not.toContain(cookie!.value);
  expect(
    await page.evaluate(() => sessionStorage.getItem('electro-dougaz-admin-token'))
  ).toBeNull();
  await page.close();

  const reopened = await browser.newContext({ storageState: state });
  try {
    const restored = await reopened.newPage();
    await restored.goto('http://localhost:3100/admin');
    await expect(restored).toHaveURL(/tableau-de-bord/);
    await restored.goto('http://localhost:3100/admin/connexion');
    await expect(restored).toHaveURL(/tableau-de-bord/);
    await restored.goto('http://localhost:3100/admin/commandes');
    await expect(restored.getByRole('heading', { name: 'Commandes', exact: true })).toBeVisible();
    const me = await restored.evaluate(
      async () =>
        (await fetch('/api/admin/auth/me', { headers: { 'X-Admin-Request': '1' } })).status
    );
    expect(me).toBe(200);
    const csrf = await restored.evaluate(
      async () => (await fetch('/api/admin/auth/logout', { method: 'POST' })).status
    );
    expect(csrf).toBe(403);
    await restored.getByRole('button', { name: /Déconnexion|Se déconnecter/ }).click();
    await expect(restored).toHaveURL(/connexion/);
    // Restoring an old cookie after logout must not resurrect its server session.
    await reopened.addCookies([cookie!]);
    const revoked = await restored.evaluate(
      async () =>
        (await fetch('/api/admin/auth/me', { headers: { 'X-Admin-Request': '1' } })).status
    );
    expect(revoked).toBe(401);
  } finally {
    await reopened.close();
  }
});

test('login without remember-me issues a session-only cookie', async ({ page, context }) => {
  await page.goto('/admin/connexion');
  await page.getByLabel('Adresse e-mail').fill('session@fixture.invalid');
  await page.getByLabel('Mot de passe', { exact: true }).fill('Fixture-Only-Password!');
  await page.getByRole('checkbox', { name: /Rester connecté/ }).uncheck();
  await page.getByRole('button', { name: /Accéder au tableau de bord/ }).click();
  await expect(page).toHaveURL(/tableau-de-bord/);
  expect(
    (await context.cookies()).find((cookie) => cookie.name === '__Host-electro-admin-session')
      ?.expires
  ).toBe(-1);
});
