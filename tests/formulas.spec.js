const path = require('path');
const { test, expect } = require('@playwright/test');

const appPath = `file://${path.resolve(__dirname, '..', 'index.html')}`;
const cell = (page, row, col) => page.getByTestId(`cell-${row}-${col}`);
const content = (page, row, col) => cell(page, row, col).locator('.cell-content');

const enter = async (page, row, col, text) => {
  await cell(page, row, col).click();
  await page.keyboard.press('Enter');
  await page.locator('.cell-input').fill(text);
  await page.keyboard.press('Enter');
};

test.beforeEach(async ({ page }) => {
  await page.goto(appPath);
  await expect(cell(page, 0, 0)).toBeVisible();
});

test('the formulas from the reported issues show the right answer', async ({ page }) => {
  await enter(page, 0, 0, 'Hello');
  await enter(page, 0, 1, 'World');
  await enter(page, 1, 0, '2356');
  await enter(page, 2, 0, '40');
  await enter(page, 2, 1, '55');

  const formulas = [
    ['=A1&" "&B1', 'Hello World'],
    ['=CONCAT(A1," ",B1)', 'Hello World'],
    ['=ROUND(A2,-1)', '2360'],
    ['=ROUND(A2,-2)', '2400'],
    ['=ROUND(A2,-3)', '2000'],
    ['=B3-A3', '15'],
    ['=IF(C6>0,"Profit 🎉","Loss 😔")', 'Profit 🎉'],
    ['=IF(C6>0,1,0)', '1'],
    ['=MIN(A2:B3)', '40'],
  ];
  for (const [row, [formula]] of formulas.entries()) await enter(page, row, 2, formula);
  for (const [row, [, answer]] of formulas.entries()) await expect(content(page, row, 2)).toHaveText(answer);

  // The answer follows a changed cell
  await enter(page, 2, 1, '30');
  await expect(content(page, 6, 2)).toHaveText('Loss 😔');
});

test('dragging the fill handle copies a formula with shifted references', async ({ page }) => {
  for (const [row, value] of ['1', '2', '3'].entries()) await enter(page, row, 0, value);
  await enter(page, 0, 1, '10');
  await enter(page, 0, 2, '=A1*$B$1');

  await cell(page, 0, 2).click();
  const handle = await page.locator('#autofillHandle').boundingBox();
  const target = await cell(page, 2, 2).boundingBox();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + 10, target.y + 10, { steps: 5 });
  await page.mouse.up();

  await expect(content(page, 1, 2)).toHaveText('20');
  await expect(content(page, 2, 2)).toHaveText('30');
});

test('the engine follows spreadsheet rules', async ({ page }) => {
  const results = await page.evaluate(() => {
    const grid = [
      [10, 'Pen', '', 0.1],
      [20, 'Book', 'x', 0.2],
      [30, 'Bag', '#DIV/0!', '7'],
    ];
    const sheet = { rows: 50, cols: 26, getValue: (row, col) => grid[row]?.[col] ?? '' };
    const run = (formula) => FormulaEngine.evaluate(formula, sheet);
    return Object.fromEntries([
      '1+2*3', '(1+2)*3', '2^3', '-2^2', '50%*10', 'D1+D2', 'A1=10', 'A1<>10', '"pen"=B1',
      'SUM(A1:A3)/COUNT(A1:A3)', 'ROUND(AVERAGE(A1:A3)/7,2)', 'ROUND(2.345,2)', 'ROUND(-2.5,0)', 'ROUNDUP(21,-1)', 'ROUNDDOWN(2.99,1)',
      'IF(AND(A1>5,A2>5),"yes","no")', 'IF(A1=0,"none",100/A1)', 'IF(C1="","blank","full")', 'IF(C1=0,"none",1/C1)',
      'IFS(A1>15,"big",A1>5,"middle")', 'SWITCH(A1,5,"five",10,"ten")', 'NOT(A1>5)',
      'COUNTA(A1:C2)', 'COUNTIF(A1:A3,">15")', 'SUMIF(B1:B3,"Bag",A1:A3)', 'AVERAGEIF(A1:A3,">=20")', 'SUM(A1,D3)', 'MIN(A1:A3)', 'MAX(A1:B3)', 'MIN(B1:B3)',
      'VLOOKUP(20,A1:B3,2)', 'XLOOKUP("Bag",B1:B3,A1:A3)', 'INDEX(A1:B3,2,2)', 'MATCH("Book",B1:B3)', 'VLOOKUP(99,A1:B3,2)',
      'LEFT("Sunday",3)', 'MID("Sunday",4,3)', 'RIGHT("Sunday",3)', 'LEN("a, (b)")', 'UPPER(B1)&"!"', 'MOD(17,5)', 'INT(-1.5)', 'SQRT(81)', '"say ""hi"""',
      'C1', 'A1/0', 'A1+B1', 'C3+1', 'SQRT(-1)', 'NOPE(1)', 'A99', 'SUM(A1:A3', '1+', 'alert(1)', 'constructor(1)', '',
    ].map((formula) => [formula, run(formula)]));
  });

  expect(results).toEqual({
    '1+2*3': 7, '(1+2)*3': 9, '2^3': 8, '-2^2': 4, '50%*10': 5, 'D1+D2': 0.3, 'A1=10': 'TRUE', 'A1<>10': 'FALSE', '"pen"=B1': 'TRUE',
    'SUM(A1:A3)/COUNT(A1:A3)': 20, 'ROUND(AVERAGE(A1:A3)/7,2)': 2.86, 'ROUND(2.345,2)': 2.35, 'ROUND(-2.5,0)': -3, 'ROUNDUP(21,-1)': 30, 'ROUNDDOWN(2.99,1)': 2.9,
    'IF(AND(A1>5,A2>5),"yes","no")': 'yes', 'IF(A1=0,"none",100/A1)': 10, 'IF(C1="","blank","full")': 'blank', 'IF(C1=0,"none",1/C1)': 'none',
    'IFS(A1>15,"big",A1>5,"middle")': 'middle', 'SWITCH(A1,5,"five",10,"ten")': 'ten', 'NOT(A1>5)': 'FALSE',
    'COUNTA(A1:C2)': 5, 'COUNTIF(A1:A3,">15")': 2, 'SUMIF(B1:B3,"Bag",A1:A3)': 30, 'AVERAGEIF(A1:A3,">=20")': 25, 'SUM(A1,D3)': 17, 'MIN(A1:A3)': 10, 'MAX(A1:B3)': 30, 'MIN(B1:B3)': 0,
    'VLOOKUP(20,A1:B3,2)': 'Book', 'XLOOKUP("Bag",B1:B3,A1:A3)': 30, 'INDEX(A1:B3,2,2)': 'Book', 'MATCH("Book",B1:B3)': 2, 'VLOOKUP(99,A1:B3,2)': '#N/A',
    'LEFT("Sunday",3)': 'Sun', 'MID("Sunday",4,3)': 'day', 'RIGHT("Sunday",3)': 'day', 'LEN("a, (b)")': 6, 'UPPER(B1)&"!"': 'PEN!', 'MOD(17,5)': 2, 'INT(-1.5)': -2, 'SQRT(81)': 9, '"say ""hi"""': 'say "hi"',
    'C1': 0, 'A1/0': '#DIV/0!', 'A1+B1': '#VALUE!', 'C3+1': '#DIV/0!', 'SQRT(-1)': '#NUM!', 'NOPE(1)': '#NAME?', 'A99': '#REF!', 'SUM(A1:A3': '#ERROR', '1+': '#ERROR', 'alert(1)': '#NAME?', 'constructor(1)': '#NAME?', '': '',
  });

  const shifted = await page.evaluate(() => [
    FormulaEngine.shift('=A1+$A1+A$1+$A$1&"A1"', 2, 1),
    FormulaEngine.shift('=SUM(Z1:Z9)', 0, 1),
    FormulaEngine.shift('=A1', -1, 0),
  ]);
  expect(shifted).toEqual(['=B3+$A3+B$1+$A$1&"A1"', '=SUM(AA1:AA9)', '=#REF!']);
});

test('formulas that refer to each other show a cycle instead of hanging', async ({ page }) => {
  await enter(page, 0, 0, '=B1+1');
  await enter(page, 0, 1, '=A1+1');
  await expect(content(page, 0, 0)).toHaveText('#CYCLE!');
  await expect(content(page, 0, 1)).toHaveText('#CYCLE!');
});
