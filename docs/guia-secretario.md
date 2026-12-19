# Guía do secretario · Toma de tempos en directo

## 1. Xestión do PIN de evento
- O PIN inicial vén da variable de contorno `CRONO_PIN` (por defecto `1234`).
- En **Axustes → PIN de cronometradores** podes consultar ou cambiar o PIN (4 díxitos).
- **QR de acceso**: en **Axustes → PIN de cronometradores → 🖨 QR de acceso para cronometradores** (`/qr-cronometradores`) imprímese unha folla A4 cun QR único que leva a `/crono` (cada cronometrador toca a súa estaxe), o PIN en grande (opcional) e os pasos. O QR usa o enderezo desde o que abres a páxina: ábrea desde o enderezo público ou o da rede local, non desde `localhost` (avísache se é así e podes editalo). Se cambias o PIN, volve imprimir a folla.
- **Revocación**: cambiar o PIN invalida de inmediato todas as sesións de cronometradores emitidas co PIN anterior; os móbiles volverán pedir o novo PIN na seguinte petición.

## 2. Panel de validación (`Toma de tempos`)
1. Inicia sesión co usuario/contrasinal do secretario e abre **Toma de tempos** (`/validacion`).
2. Preme **▶ Iniciar primeira serie** (ou escolle calquera serie no despregable **Serie en curso**). Todos os móbiles conectados recibirán a serie ao instante.
3. Cada fila mostra:
   - **Móbil**: punto verde (conectado recentemente) ou vermello (sen contacto).
   - **Nadador/a e categoría** (ou *Vacío*).
   - **Estado**: *Esperando*, *Pendiente*, *Validado* ou *Vacío*.
   - **Foto** (miniatura ampliable), **Lectura IA** (coa súa confianza) e **Confirmado** polo cronometrador.

## 3. Validar cada estaxe
- **Aceptar**: dá por bo o tempo, NP ou DQ enviado e bloquea a octavilla do cronometrador.
- **Correxir**: permite cambiar o tempo (formato estrito `00:00.00`), ou pasar a `NP`/`DQ`, quedando validado directamente.
- **Rexeitar**: devolve a octavilla do cronometrador ao estado *Esperando* para que repita a foto ou o envío.
- **Desbloquear**: abre unha estaxe xa validada para que o cronometrador poida reenviar.

## 4. Aprobar serie ou forzar avance
- **✔ Aprobar serie**: só se habilita cando todas as estaxes con nadador están validadas (e todos os nadadores *in situ* confirmados). Garda os resultados nas táboas oficiais (visibles en *Resultados*, PDF e *Exposición*) e avanza automaticamente á seguinte serie con nadadores, saltando series baleiras e cambiando de proba cando corresponde.
- **⏭ Forzar avance**: pide confirmación e avanza aínda que falten estaxes (garda as xa validadas e deixa sen tempo as pendentes).

## 5. Volver a unha serie anterior
- Selecciona a serie anterior no despregable **Serie en curso**. Todas as pantallas dos cronometradores actualízanse soas.
- As estaxes non validadas admiten envíos de inmediato; as xa validadas permanecen bloqueadas ata que premas **Desbloquear** na fila correspondente.

## 6. Nadadores engadidos in situ
- Se un cronometrador engade un nadador nunha estaxe baleira, a fila mostra o aviso **In situ sen confirmar** con nome, sexo e ano editables.
- Revisa os datos e preme **Confirmar in situ**: recálculase a categoría (incluída *Infantil*) e, ao aprobar a serie, entra na clasificación normal.

## 7. Rescate dun dispositivo caído
- Se un móbil perde batería ou falla, colle calquera outro móbil, abre `/crono/N` e introduce o PIN de evento. Admítense varios dispositivos na mesma estaxe sen pechar a sesión anterior.
- Todas as fotos gardadas inclúense na copia de seguridade (**Axustes → Descargar copia**) e pódense abrir desde **Resultados** coa icona 📷.
