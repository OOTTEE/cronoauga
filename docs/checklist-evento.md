# Checklist previa ao evento · Toma de tempos

Completa estes pasos **polo menos 24–48 horas antes da competición**:

## 1. API de Claude e control de gasto (se `TIME_READER=claude`)
- [ ] Crear unha API key na **Claude Console** (`https://console.anthropic.com`) e configurala en `ANTHROPIC_API_KEY` no `.env` do servidor *(lembra: unha subscrición de `claude.ai` NON serve como API key)*.
- [ ] Configurar un **límite de gasto mensual** (*Spend limit*) na Claude Console (p. ex. 5–10 USD) para evitar cargos inesperados.
- [ ] Probar a precisión con **10–20 fotos reais do cronómetro da piscina** (mesma iluminación e distancia) executando o script manual:
  ```bash
  ANTHROPIC_API_KEY=sk-ant-... npx tsx server/scripts/eval-time-reader.ts ./fotos-crono expected.json
  ```
- [ ] Confirmar que `TIME_READER_MODEL` (por defecto `claude-haiku-5-5`) e `TIME_READER_MIN_CONFIDENCE` (por defecto `0.8`) dan boa precisión e latencia.

## 2. Servidor, seguridade e copias
- [ ] Definir `AUTH_USER`, `AUTH_PASSWORD`, `AUTH_SECRET`, `AUTH_REQUIRED=1` e un `CRONO_PIN` de 4 díxitos novo para esta edición en `.env`.
- [ ] Verificar HTTPS activo no proxy inverso (necesario para cámara móbil, Wake Lock e cookies `Secure`).
- [ ] Comprobar que `/data` está montado no volume persistente de Docker (`cronoauga-data:/data`, onde se gardan `cronoauga.sqlite` e `/data/photos`).
- [ ] Descargar unha copia de seguridade (**Axustes → Descargar copia**) coas inscricións e series xeradas antes de empezar.

## 3. Piscina, móbiles e simulacro
- [ ] Comprobar a **cobertura Wi-Fi / 4G** a pé de piscina en todas as estaxes.
- [ ] Cargar ao 100 % os móbiles dos cronometradores (e ter polo menos **1 móbil de reserva** e baterías externas).
- [ ] Imprimir copias da [Guía do cronometrador](guia-cronometrador.md) (1 páxina por estaxe) e anotar a URL `/crono/N` e o PIN.
- [ ] Facer un **simulacro completo dunha serie** con 2 móbiles reais: entrar co PIN, facer foto, confirmar tempo, validar no panel do secretario, aprobar serie e comprobar que avanza soa e aparece en *Resultados* e *Exposición*.
