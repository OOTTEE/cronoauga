import { expect, test, type Browser, type Page } from '@playwright/test';

const MOBILE_VIEWPORT = { width: 390, height: 844 };
// Pequeno ficheiro JPEG válido para simular a foto do cronómetro (con TIME_READER=fake)
const FAKE_PHOTO = {
  name: 'crono.jpg',
  mimeType: 'image/jpeg',
  buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]),
};

async function loginSecretary(page: Page) {
  await page.goto('/');
  await page.getByLabel('Usuario').fill('e2e');
  await page.getByLabel('Contrasinal').fill('e2e-pass');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('link', { name: 'Toma de tempos' })).toBeVisible();
}

interface FixtureHeats {
  heat1: { id: number; title: string; lanes: { lane: number; name: string }[] };
  emptyHeat: { id: number; title: string };
  heatAfterEmpty: { id: number; title: string; lanes: { lane: number; name: string }[] };
  emptyLaneInHeat1: number;
}

async function prepareFixture(page: Page): Promise<FixtureHeats> {
  return page.evaluate(async () => {
    const req = async (url: string, method = 'GET', body?: unknown) => {
      const res = await fetch(url, {
        method,
        ...(body !== undefined
          ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
          : {}),
      });
      if (!res.ok) throw new Error(`${method} ${url} -> ${res.status}`);
      return res.json();
    };

    await req('/api/swimmers?confirm=all', 'DELETE');
    await req('/api/edition', 'PUT', {
      name: 'Festival E2E',
      eventDate: '2026-06-01',
      seniorFromYear: 1987,
      maxEntries: 100,
      lanes: 4,
    });
    const events = (await req('/api/events')) as { id: number; name: string }[];
    await req('/api/swimmers', 'POST', {
      name: 'Aldara F1',
      birthDate: '1999-01-10',
      sex: 'F',
      email: 'aldara@e2e.local',
      collective: '',
      entries: [{ eventId: events[0].id, seedCs: 3400 }],
    });
    await req('/api/swimmers', 'POST', {
      name: 'Bea F2',
      birthDate: '1997-02-20',
      sex: 'F',
      email: 'bea@e2e.local',
      collective: '',
      entries: [{ eventId: events[0].id, seedCs: 3500 }],
    });
    await req('/api/swimmers', 'POST', {
      name: 'Diego S2',
      birthDate: '1996-03-15',
      sex: 'M',
      email: 'diego@e2e.local',
      collective: '',
      entries: [{ eventId: events[1].id, seedCs: 3600 }],
    });

    await req('/api/heats/generate', 'POST', { strategy: 'seeded' });
    // Engade unha serie completamente baleira na primeira proba (entre a serie 1 e a da segunda proba)
    await req('/api/heats', 'POST', { eventId: events[0].id });

    const heats = (await req('/api/heats')) as {
      id: number;
      eventId: number;
      title: string;
      lanes: { lane: number; name: string }[];
    }[];
    const heat1 = heats.find((h) => h.eventId === events[0].id && h.lanes.length === 2)!;
    const emptyHeat = heats.find((h) => h.lanes.length === 0)!;
    const heatAfterEmpty = heats.find((h) => h.eventId === events[1].id && h.lanes.length === 1)!;
    const occupied = new Set(heat1.lanes.map((l) => l.lane));
    const emptyLaneInHeat1 = [1, 2, 3, 4].find((n) => !occupied.has(n))!;

    await req('/api/secretary/live/heat', 'PUT', { heatId: heat1.id });
    return { heat1, emptyHeat, heatAfterEmpty, emptyLaneInHeat1 };
  });
}

async function openCronoWithPin(browser: Browser, lane: number) {
  const ctx = await browser.newContext({ viewport: MOBILE_VIEWPORT });
  const page = await ctx.newPage();
  await page.goto(`/crono/${lane}`);
  await page.getByLabel('PIN do evento').fill('1234');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByTestId('crono-heat-title')).toBeVisible();
  return { ctx, page };
}

test.describe.serial('Toma de tempos E2E (TASK-25)', () => {
  test('fluxo principal: dous cronometradores + secretario, aprobación, salto de serie baleira e resultados', async ({
    browser,
  }) => {
    const secCtx = await browser.newContext();
    const secPage = await secCtx.newPage();
    await loginSecretary(secPage);
    const fx = await prepareFixture(secPage);

    const laneA = fx.heat1.lanes[0].lane;
    const laneB = fx.heat1.lanes[1].lane;

    const cronoA = await openCronoWithPin(browser, laneA);
    const cronoB = await openCronoWithPin(browser, laneB);

    try {
      await secPage.getByRole('link', { name: 'Toma de tempos' }).click();
      await expect(secPage.getByTestId('panel-heat-title')).toContainText(fx.heat1.title);

      // Cada cronometrador sobe foto, recibe a lectura simulada e confirma o envío
      for (const [crono, timeText] of [
        [cronoA.page, '00:34.56'],
        [cronoB.page, '00:35.12'],
      ] as const) {
        await crono.getByTestId('crono-photo-input').setInputFiles(FAKE_PHOTO);
        const timeBox = crono.getByLabel('Tempo confirmado (00:00.00)');
        await expect(timeBox).toHaveValue('00:34.56');
        if (timeText !== '00:34.56') await timeBox.fill(timeText);
        await crono.getByRole('button', { name: /Confirmar e enviar/ }).click();
        await expect(crono.getByTestId('crono-status')).toContainText('Pendente');
      }

      // O secretario ve chegar os envíos sen recargar, valida ambos e aproba a serie
      const rowA = secPage.getByTestId(`panel-lane-${laneA}`);
      const rowB = secPage.getByTestId(`panel-lane-${laneB}`);
      await expect(rowA).toContainText('00:34.56');
      await expect(rowB).toContainText('00:35.12');

      await rowA.getByRole('button', { name: 'Aceptar' }).click();
      await rowB.getByRole('button', { name: 'Aceptar' }).click();

      const approveBtn = secPage.getByRole('button', { name: /Aprobar serie/ });
      await expect(approveBtn).toBeEnabled();
      await approveBtn.click();

      // Todas as pantallas avanzan soas saltando a serie baleira ata a seguinte serie con nadadores
      await expect(secPage.getByTestId('panel-heat-title')).toContainText(fx.heatAfterEmpty.title);
      await expect(cronoA.page.getByTestId('crono-heat-title')).toContainText(fx.heatAfterEmpty.title);
      await expect(cronoB.page.getByTestId('crono-heat-title')).toContainText(fx.heatAfterEmpty.title);

      // Os tempos aparecen nos resultados normais
      await secPage.getByRole('link', { name: '6. Resultados' }).click();
      await expect(secPage.locator('table.results')).toContainText('34.56');
      await expect(secPage.locator('table.results')).toContainText('35.12');
    } finally {
      await cronoA.ctx.close();
      await cronoB.ctx.close();
      await secCtx.close();
    }
  });

  test('nadador in situ nunha estaxe baleira confirmado polo secretario entra na clasificación coa súa categoría', async ({
    browser,
  }) => {
    const secCtx = await browser.newContext();
    const secPage = await secCtx.newPage();
    await loginSecretary(secPage);
    const fx = await prepareFixture(secPage);

    const cronoEmpty = await openCronoWithPin(browser, fx.emptyLaneInHeat1);
    try {
      await expect(cronoEmpty.page.getByText('Sen nadador nesta serie')).toBeVisible();
      await cronoEmpty.page.getByRole('button', { name: /Engadir nadador in situ/ }).click();
      await cronoEmpty.page.getByLabel('Nome e apelidos').fill('Noa InSitu');
      await cronoEmpty.page.getByLabel('Sexo').selectOption('F');
      await cronoEmpty.page.getByLabel('Ano de nacemento').fill('1980');
      await cronoEmpty.page.getByRole('button', { name: 'Gardar nadador' }).click();
      await expect(cronoEmpty.page.getByTestId('crono-swimmer-name')).toHaveText('Noa InSitu');

      // Envía o tempo tras foto simulada
      await cronoEmpty.page.getByTestId('crono-photo-input').setInputFiles(FAKE_PHOTO);
      await expect(cronoEmpty.page.getByLabel('Tempo confirmado (00:00.00)')).toHaveValue('00:34.56');
      await cronoEmpty.page.getByRole('button', { name: /Confirmar e enviar/ }).click();

      // O secretario confirma o nadador in situ, valida a serie e apróbaa
      await secPage.getByRole('link', { name: 'Toma de tempos' }).click();
      const insituRow = secPage.getByTestId(`panel-lane-${fx.emptyLaneInHeat1}`);
      await expect(insituRow).toContainText('Noa InSitu');
      await insituRow.getByRole('button', { name: 'Confirmar in situ' }).click();
      await expect(insituRow).toContainText('Máster');
      await insituRow.getByRole('button', { name: 'Aceptar' }).click();

      // Marca NP nas outras dúas estaxes para poder aprobar a serie completa
      for (const l of fx.heat1.lanes) {
        const row = secPage.getByTestId(`panel-lane-${l.lane}`);
        await row.getByRole('button', { name: 'Correxir' }).click();
        await row.getByLabel('Tipo corrección').selectOption('NP');
        await row.getByRole('button', { name: 'Gardar' }).click();
      }
      await secPage.getByRole('button', { name: /Aprobar serie/ }).click();

      // Comproba que aparece nos resultados baixo a categoría Máster
      await secPage.getByRole('link', { name: '6. Resultados' }).click();
      await secPage.getByLabel('Categoría').selectOption('Máster');
      await expect(secPage.locator('table.results')).toContainText('Noa InSitu');
      await expect(secPage.locator('table.results')).toContainText('34.56');
    } finally {
      await cronoEmpty.ctx.close();
      await secCtx.close();
    }
  });

  test('volver a unha serie anterior actualiza as pantallas e permite reenviar na estaxe desbloqueada', async ({
    browser,
  }) => {
    const secCtx = await browser.newContext();
    const secPage = await secCtx.newPage();
    await loginSecretary(secPage);
    const fx = await prepareFixture(secPage);

    const laneA = fx.heat1.lanes[0].lane;
    const laneB = fx.heat1.lanes[1].lane;
    const cronoA = await openCronoWithPin(browser, laneA);
    try {
      // Validamos e aprobamos a serie 1 para estar xa na seguinte serie
      await secPage.evaluate(
        async ({ heatId, lA, lB }) => {
          const post = (u: string, b?: unknown) =>
            fetch(u, {
              method: 'POST',
              ...(b ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) } : {}),
            });
          await post(`/api/secretary/live/heats/${heatId}/lanes/${lA}/correct`, {
            tipo: 'tiempo',
            tiempo: '00:34.10',
          });
          await post(`/api/secretary/live/heats/${heatId}/lanes/${lB}/correct`, {
            tipo: 'tiempo',
            tiempo: '00:35.20',
          });
          await post(`/api/secretary/live/heats/${heatId}/approve`);
        },
        { heatId: fx.heat1.id, lA: laneA, lB: laneB },
      );

      await expect(cronoA.page.getByTestId('crono-heat-title')).toContainText(fx.heatAfterEmpty.title);

      // O secretario volve á serie 1
      await secPage.getByRole('link', { name: 'Toma de tempos' }).click();
      await secPage.getByLabel('Serie en curso').selectOption(String(fx.heat1.id));

      // O cronometrador volve automaticamente á serie 1 (aínda bloqueada por estar validada)
      await expect(cronoA.page.getByTestId('crono-heat-title')).toContainText(fx.heat1.title);
      await expect(cronoA.page.getByTestId('crono-locked')).toBeVisible();

      // O secretario desbloquea a estaxe A e o cronometrador pode reenviar
      await secPage.getByTestId(`panel-lane-${laneA}`).getByRole('button', { name: 'Desbloquear' }).click();
      await expect(cronoA.page.getByTestId('crono-locked')).toBeHidden();

      await cronoA.page.getByTestId('crono-photo-input').setInputFiles(FAKE_PHOTO);
      const timeBox = cronoA.page.getByLabel('Tempo confirmado (00:00.00)');
      await expect(timeBox).toHaveValue('00:34.56');
      await timeBox.fill('00:33.99');
      await cronoA.page.getByRole('button', { name: /Confirmar e enviar/ }).click();

      await expect(secPage.getByTestId(`panel-lane-${laneA}`)).toContainText('00:33.99');
    } finally {
      await cronoA.ctx.close();
      await secCtx.close();
    }
  });

  test('asistente de revisión: valida estaxe a estaxe co teclado e aproba a serie', async ({ browser }) => {
    const secCtx = await browser.newContext();
    const secPage = await secCtx.newPage();
    await loginSecretary(secPage);
    const fx = await prepareFixture(secPage);
    const laneA = fx.heat1.lanes[0].lane;
    const cronoA = await openCronoWithPin(browser, laneA);

    try {
      await cronoA.page.getByTestId('crono-photo-input').setInputFiles(FAKE_PHOTO);
      await cronoA.page.getByRole('button', { name: /Confirmar e enviar/ }).click();
      await expect(cronoA.page.getByTestId('crono-status')).toContainText('Pendente');

      await secPage.getByRole('link', { name: 'Toma de tempos' }).click();
      await secPage.getByRole('button', { name: 'Revisar serie' }).click();
      const wizard = secPage.getByRole('dialog', { name: 'Asistente de revisión' });

      // Estaxe A: envío pendente coa foto → Enter acepta a lectura e pasa á seguinte
      await expect(wizard.locator(`img[alt="Foto do crono da estaxe ${laneA}"]`)).toBeAttached();
      await expect(wizard.getByLabel('Tempo', { exact: true })).toHaveValue('00:34.56');
      await secPage.keyboard.press('Enter');

      // Estaxe B: sen envío → o secretario teclea o tempo e valida con Enter
      await expect(wizard).toContainText('Esperando envío do cronometrador');
      await wizard.getByLabel('Tempo', { exact: true }).fill('00:40.00');
      await wizard.getByLabel('Tempo', { exact: true }).press('Enter');

      // Resumo: Enter aproba e o asistente continúa coa seguinte serie con nadadores
      await expect(wizard).toContainText('Serie revisada');
      await secPage.keyboard.press('Enter');
      await expect(wizard).toContainText(fx.heatAfterEmpty.title);
      await secPage.keyboard.press('Escape');
      await expect(secPage.getByTestId('panel-heat-title')).toContainText(fx.heatAfterEmpty.title);
    } finally {
      await cronoA.ctx.close();
      await secCtx.close();
    }
  });
});
