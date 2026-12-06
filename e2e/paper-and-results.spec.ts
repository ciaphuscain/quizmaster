import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { freshApp } from './helpers';

test('team answer sheet PDF and results CSV', async ({ page, context }) => {
  await freshApp(page);
  await page.goto('/quizzes?generate=1');
  await page.getByTestId('gen-count').fill('4');
  await page.getByTestId('generate-go').click();
  await expect(page.getByTestId('round-0').getByTestId('round-question')).toHaveCount(4);

  await page.goto('/import-export');
  await page.getByTestId('export-scope').selectOption({ index: 1 });
  const d = page.waitForEvent('download');
  await page.getByTestId('export-team-sheet').click();
  const pdf = fs.readFileSync(await (await d).path());
  expect(pdf.subarray(0, 4).toString()).toBe('%PDF');

  await page.goto('/quizzes');
  await page.getByRole('button', { name: /Geography quiz 1 rounds/ }).click();
  const hostP = context.waitForEvent('page');
  await page.getByTestId('start-presentation').click();
  const host = await hostP;
  for (const t of ['Owls', 'Foxes']) { await host.getByTestId('new-team').fill(t); await host.getByTestId('add-team').click(); }
  await host.getByTestId('next-action').click();
  await host.getByRole('button', { name: 'Mark Foxes correct' }).click();
  const c = host.waitForEvent('download');
  await host.getByTestId('export-results').click();
  const csv = fs.readFileSync(await (await c).path(), 'utf8').replace(/^﻿/, '').trim().split('\r\n');
  expect(csv[0]).toMatch(/^Rank,Team,Flags of the World,Other adjustments,Total,Correct answers$/);
  expect(csv[1]).toMatch(/^1,Foxes,\d+,0,\d+,1$/);
  expect(csv[2]).toBe('2,Owls,0,0,0,0');
});
