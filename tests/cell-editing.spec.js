const path = require('path');
const { test, expect } = require('@playwright/test');

const appPath = `file://${path.resolve(__dirname, '..', 'index.html')}`;
const cell = (page, row, col) => page.getByTestId(`cell-${row}-${col}`);
const content = (page, row, col) => cell(page, row, col).locator('.cell-content');
const editor = (page) => page.locator('.cell-input');

// Select a cell and type straight into it, as a student does
const typeInto = async (page, row, col, text) => {
  await cell(page, row, col).click();
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
};

test.beforeEach(async ({ page }) => {
  await page.goto(appPath);
  await expect(cell(page, 0, 0)).toBeVisible();
});

test('typing into a selected cell keeps every character once', async ({ page }) => {
  await typeInto(page, 0, 0, 'Monday');
  await typeInto(page, 1, 0, '12');
  await typeInto(page, 2, 0, '=A2+3');

  await expect(content(page, 0, 0)).toHaveText('Monday');
  await expect(content(page, 1, 0)).toHaveText('12');
  await expect(content(page, 2, 0)).toHaveText('15');
});

test('average of a typed column stays correct as the range grows', async ({ page }) => {
  for (const [row, value] of ['10', '20', '30', '40'].entries()) await typeInto(page, row, 0, value);
  await typeInto(page, 0, 1, '=AVERAGE(A1:A2)');
  await typeInto(page, 1, 1, '=AVERAGE(A1:A3)');
  await typeInto(page, 2, 1, '=AVERAGE(A1:A4)');

  await expect(content(page, 0, 1)).toHaveText('15');
  await expect(content(page, 1, 1)).toHaveText('20');
  await expect(content(page, 2, 1)).toHaveText('25');
});

test('double-click opens the cell and a click places the cursor in the text', async ({ page }) => {
  await typeInto(page, 0, 0, '12345');
  await cell(page, 0, 0).dblclick();
  await expect(editor(page)).toHaveValue('12345');

  await editor(page).click({ position: { x: 3, y: 8 } });
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.type('0');
  await page.keyboard.press('Enter');
  await expect(content(page, 0, 0)).toHaveText('102345');
});

test('Backspace while editing removes one character', async ({ page }) => {
  await cell(page, 0, 0).click();
  await page.keyboard.type('=SUM(A2:A55');
  await page.keyboard.press('Backspace');
  await expect(editor(page)).toHaveValue('=SUM(A2:A5');
});

test('clicking another cell keeps the text being typed', async ({ page }) => {
  await cell(page, 0, 0).click();
  await page.keyboard.type('Total');
  await cell(page, 3, 1).click();

  await expect(editor(page)).toHaveCount(0);
  await expect(content(page, 0, 0)).toHaveText('Total');
});

test('Escape drops the change and one undo reverts one edit', async ({ page }) => {
  await typeInto(page, 0, 0, 'one');
  await cell(page, 0, 0).click();
  await page.keyboard.press('F2');
  await page.keyboard.type(' more');
  await page.keyboard.press('Escape');
  await expect(content(page, 0, 0)).toHaveText('one');

  await typeInto(page, 0, 0, 'two');
  await page.keyboard.press('Control+z');
  await expect(content(page, 0, 0)).toHaveText('one');
});

test('the formula bar takes typing without opening a grid cell', async ({ page }) => {
  await cell(page, 0, 0).click();
  const bar = page.locator('#formulaInput');
  await bar.click();
  await page.keyboard.type('Hello');
  await expect(bar).toHaveValue('Hello');
  await page.keyboard.press('Enter');

  await expect(content(page, 0, 0)).toHaveText('Hello');
  await expect(editor(page)).toHaveCount(0);
});
