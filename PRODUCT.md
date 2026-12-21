# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Secretaría** (1–2 persoas): portátil nunha mesa a pé de piscina. Importa inscricións, xera series, imprime octavillas, valida os tempos que chegan en directo e publica resultados.
- **Cronometradores/as** (voluntarios, un por estaxe): o seu propio móbil, mans molladas, piscina cuberta. Fan foto ao crono e envían o tempo da súa estaxe en cada serie.
- **Público na grada**: ve as clasificacións nun proxector (`/exposicion`), sen interactuar.

## Product Purpose

Cronoauga organiza unha competición de natación de principio a fin (inscritos → series → octavillas → tempos → resultados → exposición), substituíndo o fluxo anterior de Google Forms/Sheets/Docs + Apps Script. Pensada para o Festival Campus Auga, pero xenérica. Éxito: a proba non se detén por culpa da ferramenta e os resultados saen correctos e ao momento.

## Positioning

Toma de tempos distribuída: cada cronometrador envía desde o seu móbil o tempo coa foto do cronómetro como evidencia (lectura automática opcional), e a secretaría valida serie a serie en directo antes de publicar.

## Operating Context

- Día da proba nunha piscina cuberta; luz interior, ambiente húmido e ruidoso.
- Octavillas A7 impresas e follas QR/PIN para os cronometradores.
- App local (`npm start`) ou servidor detrás de HTTPS; login único para secretaría; PIN de evento para `/crono`.

## Capabilities and Constraints

- Interface **só en galego** (incluída `/crono`).
- Impresión: listaxes, octavillas A7 con liñas de corte, resultados, folla QR.
- Estados de estaxe: baleiro, agardando envío, pendente de validar, validado, rexeitado.
- Nadadores/as in situ engadidos desde a estaxe; categoría «Infantil» para menores (fóra de competición).
- Lectura de cronómetro por IA opcional (`TIME_READER`), con confianza e revisión manual.

## Brand Commitments

Nome: **Cronoauga** (evento: Festival Campus Auga). A identidade visual anterior (azul #0c4987 / verde #96b944) non é vinculante: redeseño aprobado.

## Evidence on Hand

Datos reais de inscricións e fotos de cronómetro só en bases locais/produción; non inventar resultados nin clubs reais en material público.

## Product Principles

1. A proba nunca agarda pola ferramenta: cada pantalla ten unha acción principal evidente.
2. Todo tempo ten evidencia (foto ou entrada manual explícita).
3. A secretaría ve o estado de toda a serie dunha ollada.
4. Funciona con mans molladas e presa: obxectivos grandes, contraste alto, sen xestos finos.

## Accessibility & Inclusion

WCAG 2.2 AA: contraste ≥4.5:1, obxectivos táctiles ≥44px (≥56px en `/crono`), navegación por teclado na secretaría, `prefers-reduced-motion`.
