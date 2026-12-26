import { expect, type Page } from '@playwright/test';

export async function start(page: Page) {
  await page.goto('/');
  await page.getByTestId('ob-start').click();
  await page.getByTestId('ob-skip').click();
}
export async function closeTop(page: Page) {
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
}
export async function openTool(page: Page, name: string) {
  await page.getByTestId('tab-tools').click();
  await page.locator(`[data-tool="${name}"]`).click();
}
/** Incolla la risposta di un'AI e la mette tra le proposte. */
export async function paste(page: Page, answer: unknown) {
  await openTool(page, 'proposals');
  await page.getByTestId('paste-open').click();
  await page.getByTestId('paste-text').fill(typeof answer === 'string' ? answer : JSON.stringify(answer));
  await page.getByTestId('paste-read').click();
  await page.getByTestId('paste-add').click();
  await expect(page.getByTestId('paste-add')).toHaveCount(0);
}
/** Contenuto dell'archivio, letto dal database e non dalla memoria. */
export const snapshot = <T = Record<string, never>>(page: Page): Promise<T> =>
  page.evaluate(() => (window as unknown as { __diario: { repo: { snapshot(a: string): Promise<unknown> } } }).__diario.repo.snapshot('')) as Promise<T>;
export const day = (n = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
