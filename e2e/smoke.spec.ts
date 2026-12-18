import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const FIXTURE = fileURLToPath(new URL('../fixtures/inscricions-exemplo.xlsx', import.meta.url));
const SHOTS = process.env.E2E_SHOTS;

test('fluxo do día da proba: importar → series → octavillas → tempos → resultados → exposición', async ({
  page,
  context,
}) => {
  // 0. Login
  await page.goto('/');
  await page.getByLabel('Usuario').fill('e2e');
  await page.getByLabel('Contrasinal').fill('e2e-pass');
  await page.getByRole('button', { name: 'Entrar' }).click();

  // 1. Importar
  await page.getByLabel('Ficheiro de inscricións').setInputFiles(FIXTURE);
  await expect(page.getByText('Vista previa: 16 nadadores/as')).toBeVisible();
  await page.getByRole('button', { name: 'Confirmar importación' }).click();
  await expect(page.getByText('16 novos')).toBeVisible();

  // 2. Inscritos
  await page.getByRole('link', { name: '2. Inscritos' }).click();
  await expect(page.getByText('16 persoas')).toBeVisible();

  // 3. Series
  await page.getByRole('link', { name: '3. Series' }).click();
  await page.getByRole('button', { name: 'Xerar series' }).click();
  await expect(page.getByText('Serie 2: 50m Bolboreta Feminino')).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/series.png`, fullPage: true });

  // 4. Octavillas: A6, catro por folla A4
  await page.getByRole('link', { name: '4. Octavillas' }).click();
  await expect(page.locator('.sheet-page').first()).toBeVisible();
  const sheets = await page.locator('.sheet-page').count();
  const pdf = (await page.pdf({ format: 'A4' })).toString('latin1');
  expect(pdf.match(/\/Type\s*\/Page[^s]/g)?.length).toBe(sheets);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/octavillas.png`, fullPage: true });

  // Pantalla de exposición aberta noutra lapela antes de meter tempos
  const display = await context.newPage();
  await display.goto('/exposicion');
  await expect(display.getByText('Agardando resultados')).toBeVisible();

  // 5. Tempos só co teclado
  await page.getByRole('link', { name: '5. Tempos' }).click();
  await page.getByRole('button', { name: /Serie 2: Feminino/ }).click();
  const first = page.getByLabel('Estaxe 4 crono 1');
  await first.click();
  for (const t of ['35.10', '35,30', '3520']) {
    await page.keyboard.type(t);
    await page.keyboard.press('Enter');
  }
  await expect(page.getByTestId('final-4')).toHaveText('35.20');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/tempos.png`, fullPage: true });

  // 6. Resultados e exposición en directo
  await expect(display.locator('table.results')).toContainText('35.20', { timeout: 2000 });
  if (SHOTS) await display.screenshot({ path: `${SHOTS}/exposicion.png` });
  await page.getByRole('link', { name: '6. Resultados' }).click();
  await expect(page.locator('table.results')).toContainText('35.20');
});
