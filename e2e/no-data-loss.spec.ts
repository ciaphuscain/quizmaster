import { test, expect } from '@playwright/test';
import { freshApp, quickCreate } from './helpers';

test('an edit made right before leaving the editor is not lost', async ({ page }) => {
  await freshApp(page);
  await quickCreate(page, 'logo-normal');
  await page.getByTestId('brand-answer').fill('Last Second Edit');
  await page.getByRole('link', { name: 'Question Bank' }).click(); // leave immediately (inside the autosave delay)
  await expect(page.getByTestId('question-row')).toContainText('Last Second Edit');
});

test('an edit made right before switching to another question is not lost', async ({ page }) => {
  await freshApp(page);
  await quickCreate(page, 'movie-emojis');
  const firstUrl = page.url();
  await quickCreate(page, 'movie-emojis');
  await page.getByTestId('movie-answer').fill('Switch Edit');
  await page.getByRole('tab', { name: 'Questions' }).click();
  await page.getByRole('list', { name: 'Questions' }).getByRole('button', { name: /Untitled/ }).last().click(); // the other (older) question
  await expect(page).toHaveURL(firstUrl);
  await page.getByRole('link', { name: 'Question Bank' }).click();
  await expect(page.getByTestId('question-row').filter({ hasText: 'Switch Edit' })).toHaveCount(1);
});

test('crash recovery: unsaved changes are restored after a refresh, undoable; stale snapshots ignored', async ({ page }) => {
  await freshApp(page);
  await quickCreate(page, 'logo-normal');
  await page.getByTestId('brand-answer').fill('Saved Brand');
  await expect(page.getByTestId('save-status')).toContainText('Saved', { timeout: 15_000 });
  const id = page.url().split('/edit/')[1];
  // simulate a tab killed before IndexedDB finished: plant exactly what the beforeunload handler writes
  const plant = (answer: string, staleBy: number) => page.evaluate(async ({ id, answer, staleBy }) => {
    const req = indexedDB.open('quizmaster-studio');
    const db: IDBDatabase = await new Promise((r) => { req.onsuccess = () => r(req.result); });
    const q = await new Promise<{ version: number; correctAnswer: string }>((r) => { const g = db.transaction('questions').objectStore('questions').get(id); g.onsuccess = () => r(g.result); });
    db.close();
    localStorage.setItem(`qm-recovery:${id}`, JSON.stringify({ baseVersion: q.version - staleBy, at: Date.now(), draft: { ...q, correctAnswer: answer, content: { ...(q as unknown as { content: object }).content, brand: answer } } }));
  }, { id, answer, staleBy });
  await plant('Crash Edit', 0);
  await page.reload();
  await expect(page.getByTestId('brand-answer')).toHaveValue('Crash Edit');
  await expect(page.getByText('Recovered unsaved changes')).toBeVisible();
  await page.getByTestId('undo').click();
  await expect(page.getByTestId('brand-answer')).toHaveValue('Saved Brand');
  await expect(page.getByTestId('save-status')).toContainText('Saved', { timeout: 15_000 });
  // a snapshot older than what is stored must never overwrite newer data
  await plant('Stale Edit', 1);
  await page.reload();
  await expect(page.getByTestId('brand-answer')).toHaveValue('Saved Brand');
  expect(await page.evaluate((id) => localStorage.getItem(`qm-recovery:${id}`), id)).toBeNull();
});
