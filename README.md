# Cronoauga

App local para organizar competicións de natación (pensada para o Festival Campus Auga, pero xenérica)

App web local que substitúe o fluxo de Google Forms/Sheets/Docs + Apps Script:
inscritos → series (táboa de saídas) → octavillas de cronometraxe → tempos → resultados → pantalla de exposición.

## Instalación (unha vez)

Require **Node 24+**.

```bash
git clone git@github.com:OOTTEE/cronoauga.git
cd cronoauga
npm install
```

## Arrancar

```bash
npm start          # compila a web e serve todo en http://localhost:3000
```

Ou, sen abrir terminal: dobre clic en `start.bat` (Windows) ou executa `./start.sh` (Linux/macOS).
Comproban a versión de Node e instalan as dependencias a primeira vez.

Os datos gárdanse en `data/cronoauga.sqlite` (unha BD antiga `campus-auga.sqlite` renoméase soa ao arrancar) (cambiar con `DB_PATH=...`; porto con `PORT=...`).

## Acceso con usuario e contrasinal

Por defecto (uso local con `start.sh`) a app non pide login. Para activalo, copia `.env.example` a `.env` (non se
sube a git) e enche os valores; o servidor leo ao arrancar. As variables do contorno teñen prioridade sobre `.env`.

| Variable                     | Uso                                                                                                                           |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `AUTH_USER`, `AUTH_PASSWORD` | Usuario e contrasinal únicos. Con ambas definidas, toda a app (incluída a exposición) pide login.                             |
| `AUTH_SECRET`                | Clave para asinar a sesión (texto longo aleatorio, p. ex. `openssl rand -hex 32`). Sen ela, as sesións pérdense ao reiniciar. |
| `AUTH_SESSION_HOURS`         | Duración da sesión en horas (por defecto 12).                                                                                 |
| `AUTH_REQUIRED=1`            | O servidor non arranca se faltan `AUTH_USER`/`AUTH_PASSWORD` (evita publicala aberta por erro).                               |

Tras 5 intentos fallidos nun minuto desde a mesma IP, o login rexeita os seguintes durante un minuto. «Saír» pecha a
sesión. Publicada en Internet, sempre detrás de HTTPS (a cookie márcase `Secure` cando a petición chega por HTTPS).

## Despregue nun servidor (Docker)

Require Docker con Compose (ou Podman con podman-compose).

```bash
git clone git@github.com:OOTTEE/cronoauga.git && cd cronoauga
cp .env.example .env        # enche AUTH_USER, AUTH_PASSWORD e AUTH_SECRET (openssl rand -hex 32)
docker compose up -d --build
docker compose ps           # debe quedar "healthy"
```

- A imaxe corre como usuario sen privilexios e non arranca sen `AUTH_USER`/`AUTH_PASSWORD` (`AUTH_REQUIRED=1`).
- Os datos van no volume `cronoauga-data` (`/data/cronoauga.sqlite`): sobreviven a `down`/`up` e ás actualizacións.
- O porto publícase só en `127.0.0.1:3000`. Para abrila a Internet ponse diante un proxy inverso con HTTPS;
  `TRUST_PROXY=1` (xa no compose) fai que a app vexa a IP real e o HTTPS (cookie `Secure`). Exemplo con Caddy
  (certificado de Let's Encrypt automático):

  ```
  cronoauga.example.org {
  	reverse_proxy 127.0.0.1:3000
  }
  ```

  Con nginx, ademais de `proxy_pass`, envía `X-Forwarded-For` e `X-Forwarded-Proto`; a pantalla de exposición
  usa eventos en directo (SSE) e a app xa manda `X-Accel-Buffering: no` para que nginx non os agrupe.

- **Actualizar**: `git pull && docker compose up -d --build`.
- **Copias**: desde a app (Axustes → «Descargar copia»), ou copiando o volume coa app parada:
  `docker compose stop && docker compose cp cronoauga:/data ./copia-data && docker compose start`.

## Uso o día da proba

1. **Axustes**: nome e data da edición (a data decide quen é menor → categoría _Infantil_, fóra de concurso), ano de corte Sénior/Máster
   (por defecto 1987), estaxes, nº de cronometradores por estaxe e regra do tempo final (mediana / media / primeira).
2. **Importar**: descarga as respostas do formulario (Ficheiro → Descargar → .xlsx ou .csv) e súbeas. Revisa os avisos
   da vista previa (nomes con díxitos, emails repetidos, marcas raras) e confirma. Podes reimportar cando queiras:
   actualiza sen duplicar (clave: email + nome).
3. **Inscritos**: filtra e corrixe categorías se fai falla (unha categoría cambiada a man non se sobrescribe).
   «+ Engadir inscrito/a» dá de alta a man (inscricións tardías); «Editar» cambia calquera dato, probas e marcas;
   «Eliminar» borra unha persoa (coas súas estaxes e tempos) e «Eliminar todos» baleira a lista (hai que escribir BORRAR).
   «Imprimir / PDF» xera o listado INSCRITOS/AS.
4. **Series**: escolle a agrupación («Separar por categoría» e, para cada grupo, «Mixta» ou «Por sexo») e
   preme «Xerar series». Para axustar a man, arrastra un nome (ou tócao e toca o destino) a unha serie da mesma
   proba: unha liña azul marca onde entra (entre dúas estaxes) ou resáltase a estaxe libre; os demais desprázanse
   cara á estaxe libre máis próxima e ninguén é substituído. Na cabeceira vai á primeira estaxe libre do centro cara fóra.
   A man pódense ocupar todas as estaxes da piscina; unha serie chea márcase en vermello e non admite máis.
   As series editadas quedan 🔒 bloqueadas e non cambian ao rexenerar.
   «+ Serie baleira» engade unha serie á proba; as baleiras pódense borrar. «Imprimir táboa de saídas» xera o PDF.
5. **Octavillas**: unha octavilla A7 por serie e estaxe, 8 por folla A4 (2×4) con liñas de corte. Cada unha leva
   proba, número de serie, estaxe, nadador/a (se a estaxe está baleira, unha liña para escribilo a man) e un
   cadro para o tempo (mm:ss.cc). Van ordenadas por estaxe e despois por serie, e cada estaxe empeza folla nova:
   ao recortar, cada montón é dunha estaxe e entrégase ao seu cronometrador. Despois os tempos pásanse en
   «Tempos». Opcional: texto de cabeceira e logo. Imprime a tamaño real (100 %).
6. **Tempos**: escolle a serie (✅ = completa). Escribe as lecturas (`35.42`, `35,42`, `1:05.3`, `10542`); Enter pasa
   ao seguinte campo e gárdase só. «Manual» forza o tempo final; DNS/DSQ marcan non presentado/descualificado.
7. **Resultados**: por proba, sexo e categoría, e TOTAL (só con 4 probas válidas). Imprimir unha ou todas as
   clasificacións, ou «Exportar XLSX».
8. **Exposición** (ligazón ↗, ideal nun proxector; dobre clic = pantalla completa): rota as clasificacións e
   actualízase soa ao gardar tempos.

**Copias de seguridade**: Axustes → «Descargar copia (JSON)» antes e despois da proba; «Restaurar copia» substitúe
todos os datos.

## Desenvolvemento

```bash
npm run dev    # Vite (http://localhost:5173) + API con recarga
npm test       # tests unitarios e de integración (Vitest)
npm run e2e    # test E2E (Playwright; primeira vez: npx playwright install chromium)
npm run lint
```

Para probar sen datos reais: importa `fixtures/inscricions-exemplo.xlsx` (16 inscricións ficticias co formato do
formulario; rexenérase con `cd server && npx tsx scripts/make-fixture.ts`). Os tests tamén o usan.

Estrutura: `shared/` (dominio puro: tempos, categorías, series, clasificacións), `server/` (Fastify + `node:sqlite`,
importación con exceljs), `web/` (React).

### Series: estratexias

`shared/src/heats/` define `HeatStrategy`, con dúas estratexias:

- `legacy` (por defecto): porta do Apps Script orixinal (`Xerar_series.md`). Por defecto ocupa as estaxes centrais (a metade da piscina: 4,5,3,6 con 8 estaxes) coa mellor marca na 4;
  os máis lentos e sen marca van primeiro e a numeración é correlativa entre probas. Cos datos reais da edición dá
  exactamente as mesmas series ca o script. Non replica un fallo do orixinal: se nunha proba non había menores,
  saltaba a primeira serie feminina.
- `seeded`: usa todas as estaxes (4,5,3,6,2,7,1,8).

As dúas respectan a **agrupación** (axuste `heatGrouping`): sen separar por categoría hai dous grupos, Infantil e
Adultos (Sénior + Máster + Universidade de Vigo); separando, un por categoría. Cada grupo pode ser mixto ou por sexo. «Estaxes por serie» fixa cantas estaxes se ocupan (do centro cara fóra:
4,5,3,6,2,7…); por defecto, a metade da piscina en `legacy` e todas en `seeded`. As estaxes da piscina están en Axustes.
Orde dentro de cada proba (recalcúlase tras cada edición): adultos Feminino (por categoría: Sénior, Máster,
Universidade de Vigo), Masculino, Mixta; despois Infantil (Mixta, ou Feminino e Masculino) e ao final as series
baleiras. Por defecto (sen separar, Infantil mixta, adultos por sexo) é o agrupamento do Apps Script, pero
Infantil vai ao final e titúlase «Infantil Mixta» en vez de «Menores». As series numéranse sempre de 1 a N entre todas as probas.

## Licenza

[MIT](LICENSE)
