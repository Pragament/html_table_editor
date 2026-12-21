const fs = require('fs');
const http = require('http');
const path = require('path');
const { test, expect } = require('@playwright/test');

// Serves the app on localhost, because sign-in does not run from file://.
const root = path.resolve(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript' };
let server;
let appUrl;

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    const name = path.basename(new URL(req.url, 'http://localhost').pathname) || 'index.html';
    const file = path.join(root, name);
    if (!fs.existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': types[path.extname(name)] || 'text/plain' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((resolve) => server.listen(0, 'localhost', resolve));
  appUrl = `http://localhost:${server.address().port}/`;
});
test.afterAll(() => new Promise((resolve) => {
  server.close(resolve);
  server.closeAllConnections();
}));

// Fake SSO server with a made-up student. "signedIn" is the session shared by all apps.
async function mockSso(page, sso) {
  const session = { student: { name: 'Test Student' }, accountKey: 'test', csrfToken: 'test-csrf', expiresAt: Date.now() + 3600000 };
  await page.route('http://localhost:3001/api/**', async (route) => {
    if (sso.offline) return route.abort('failed');
    const request = route.request();
    const headers = { 'Access-Control-Allow-Origin': new URL(appUrl).origin, 'Access-Control-Allow-Credentials': 'true' };
    const fail = (status, message) => route.fulfill({ status, headers, json: { error: { code: 'TEST', message } } });
    const url = request.url();
    if (url.endsWith('/auth/login')) {
      const body = request.postDataJSON();
      if (body.pin !== '123456') return route.fulfill({ status: 400, headers, json: { error: { code: 'SCHOOL_PIN_REJECTED', message: 'Check the school PIN.' } } });
      sso.lastLogin = body;
      const ok = body.admission === 'TEST-001' && (body.method === 'password'
        ? body.password === sso.password
        : body.method === 'class_pin' && body.phone === '9876543210' && [undefined, '', '654321'].includes(body.classPin));
      if (!ok) return fail(401, 'Unable to verify these details.');
      sso.signedIn = true;
      return route.fulfill({ headers, json: session });
    }
    if (url.endsWith('/auth/password')) {
      const body = request.postDataJSON();
      if (body.pin !== '123456' || body.admission !== 'TEST-001' || body.phone !== '9876543210' || body.classPin !== '654321') return fail(401, 'Those details did not work.');
      sso.password = body.newPassword;
      sso.signedIn = true;
      return route.fulfill({ headers, json: session });
    }
    if (!sso.signedIn) return fail(401, 'Sign in again.');
    if (url.endsWith('/auth/logout')) {
      if (request.headers()['x-csrf-token'] !== 'test-csrf') return fail(403, 'Missing CSRF token.');
      sso.signedIn = false;
      return route.fulfill({ status: 204, headers });
    }
    return route.fulfill({ headers, json: session });
  });
}

async function signIn(page, phone, pin = '123456') {
  await page.locator('#studentPin').fill('');
  await page.locator('#studentPin').click();
  await page.keyboard.type(pin);
  await page.locator('#studentAdmission').click();
  await page.keyboard.type('TEST-001');
  await page.locator('#studentPhone').click();
  await page.keyboard.type(phone);
  await page.keyboard.press('Enter');
}

test('student signs in and out without touching the spreadsheet', async ({ page }) => {
  const sso = { signedIn: false };
  await mockSso(page, sso);
  await page.goto(appUrl);
  const button = page.locator('#studentLoginButton');
  await button.click();

  await signIn(page, '9876543210', '000000');
  await expect(page.locator('#studentLoginMessage')).toHaveText('Check the school PIN.');
  expect(await page.evaluate(() => localStorage.getItem('sheetstudio-school-pin'))).toBeNull();

  await page.locator('#studentAdmission').fill('');
  await signIn(page, '1111111111');
  await expect(page.locator('#studentLoginMessage')).toHaveText('Unable to verify these details.');
  await expect(page.locator('#studentPhone')).toHaveValue('');

  await page.locator('#studentAdmission').fill('');
  await signIn(page, '9876543210');
  await expect(button).toHaveText('👤 Test Student');
  // Typing in the form must not reach the selected cell.
  await expect(page.locator('.cell-input')).toHaveCount(0);
  await expect(page.getByTestId('cell-0-0').locator('.cell-content')).toHaveText('');
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  expect(stored).not.toContain('9876543210');
  expect(stored).not.toContain('TEST-001');

  await page.locator('#studentSignOut').click();
  await expect(button).toHaveText('👤 Student sign in');
  expect(sso.signedIn).toBe(false);

  // The school PIN is remembered for the next sign-in on this device.
  await page.reload();
  await button.click();
  await expect(page.locator('#studentPin')).toHaveValue('123456');
  await expect(page.locator('#studentAdmission')).toHaveValue('');
});

test('follows sign-in and sign-out from another app', async ({ page }) => {
  const sso = { signedIn: true };
  await mockSso(page, sso);
  await page.goto(appUrl);
  const button = page.locator('#studentLoginButton');
  await expect(button).toHaveText('👤 Test Student');
  sso.signedIn = false;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(button).toHaveText('👤 Student sign in');
  sso.signedIn = true;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(button).toHaveText('👤 Test Student');
});

test('spreadsheet keeps working when the sign-in server is offline', async ({ page }) => {
  await mockSso(page, { offline: true });
  await page.goto(appUrl);
  await page.locator('#studentLoginButton').click();
  await signIn(page, '9876543210');
  await expect(page.locator('#studentLoginMessage')).toContainText('Your local work is safe');
  await page.locator('#studentLoginClose').click();

  const cell = page.getByTestId('cell-0-0');
  await cell.click();
  await page.keyboard.press('Enter');
  await page.locator('.cell-input').fill('42');
  await page.keyboard.press('Enter');
  await expect(cell.locator('.cell-content')).toHaveText('42');
});

test('signs in with an own password and sets one with the class PIN', async ({ page }) => {
  const sso = { signedIn: false };
  await mockSso(page, sso);
  await page.goto(appUrl);
  const button = page.locator('#studentLoginButton');
  await button.click();

  // Class PIN sign-in sends the method, class PIN and phone, like Slide Studio and HTML Studio.
  await page.locator('#studentPin').fill('123456');
  await page.locator('#studentAdmission').fill('TEST-001');
  await page.locator('#studentClassPin').fill('654321');
  await page.locator('#studentPhone').fill('9876543210');
  await page.locator('#studentLoginSubmit').click();
  await expect(button).toHaveText('👤 Test Student');
  expect(sso.lastLogin).toMatchObject({ method: 'class_pin', classPin: '654321', phone: '9876543210' });
  await expect(page.locator('#studentClassPin')).toHaveValue('');
  await page.locator('#studentSignOut').click();
  await expect(button).toHaveText('👤 Student sign in');

  // Set a password: the shared dialog needs the class PIN, admission number and phone, and signs in.
  await page.locator('#studentSetPassword').click();
  const setDialog = page.locator('.student-password-dialog');
  await expect(setDialog.locator('input[name="pin"]')).toHaveValue('123456');
  await setDialog.locator('input[name="admission"]').fill('TEST-001');
  await setDialog.locator('input[name="phone"]').fill('9876543210');
  await setDialog.locator('input[name="classPin"]').fill('654321');
  await setDialog.locator('input[name="newPassword"]').fill('Garden-2026');
  await setDialog.locator('input[name="repeat"]').fill('Garden-2026');
  await setDialog.getByRole('button', { name: 'Save password' }).click();
  await expect(button).toHaveText('👤 Test Student');
  await expect(setDialog).toHaveCount(0);
  // Typing in that dialog did not reach the spreadsheet.
  await expect(page.getByTestId('cell-0-0').locator('.cell-content')).toHaveText('');
  await page.locator('#studentSignOut').click();

  // Own password: no phone or class PIN needed.
  await page.locator('input[name="studentMethod"][value="password"]').check();
  await expect(page.locator('#studentPhone')).toBeHidden();
  await page.locator('#studentAdmission').fill('TEST-001');
  await page.locator('#studentPassword').fill('wrong-pass');
  await page.locator('#studentLoginSubmit').click();
  await expect(page.locator('#studentLoginMessage')).toHaveText('Unable to verify these details.');
  await expect(page.locator('#studentPassword')).toHaveValue('');
  await page.locator('#studentAdmission').fill('TEST-001');
  await page.locator('#studentPassword').fill('Garden-2026');
  await page.locator('#studentLoginSubmit').click();
  await expect(button).toHaveText('👤 Test Student');
  expect(sso.lastLogin).toMatchObject({ method: 'password', password: 'Garden-2026' });
  expect(sso.lastLogin.phone).toBeUndefined();
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  expect(stored).not.toContain('Garden-2026');
  expect(stored).not.toContain('654321');
});
