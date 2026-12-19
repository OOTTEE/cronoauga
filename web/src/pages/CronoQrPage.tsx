import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { useApi } from '../api.ts';
import { PrintButton } from '../components/PrintButton.tsx';

/**
 * Folla A4 para imprimir co QR de acceso dos cronometradores: leva a /crono (cada un escolle a súa
 * estaxe). O PIN vai impreso á parte, non dentro do QR, para que non quede nunha URL.
 */
export default function CronoQrPage() {
  const [url, setUrl] = useState(`${window.location.origin}/crono`);
  // localhost no QR non serve: no móbil apuntaría ao propio móbil
  const local = /^https?:\/\/(localhost|127\.|\[::1\])/i.test(url);
  const pinApi = useApi<{ pin: string }>('/api/secretary/crono/pin');
  const [svg, setSvg] = useState('');
  const [showPin, setShowPin] = useState(true);
  const [title, setTitle] = useState('Cronometradores');

  useEffect(() => {
    // corrección alta: aguanta impresións con pouca tinta ou papel engurrado
    if (url) QRCode.toString(url, { errorCorrectionLevel: 'H', margin: 0 }).then(setSvg);
  }, [url]);

  return (
    <section>
      <div className="config no-print">
        <label>
          Enderezo do QR
          <input value={url} onChange={(e) => setUrl(e.target.value.trim())} size={40} />
        </label>
        <label>
          Título
          <input value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label>
          <input type="checkbox" checked={showPin} onChange={(e) => setShowPin(e.target.checked)} /> Imprimir
          o PIN
        </label>
        <PrintButton />
      </div>
      {local && (
        <p className="error no-print">
          Este enderezo só funciona neste ordenador. Cámbiao polo enderezo público ou o da rede local (o
          servidor amósao ao arrancar: «na rede local: http://…»).
        </p>
      )}
      <div className="qr-sheet">
        <h1>{title}</h1>
        <p className="qr-lead">Escanea o código co móbil para anotar os tempos</p>
        <div
          className="qr-code"
          role="img"
          aria-label={`Código QR de ${url}`}
          dangerouslySetInnerHTML={{ __html: svg }}
        />
        <p className="qr-url">{url}</p>
        {showPin && pinApi.data && (
          <p className="qr-pin">
            PIN <strong>{pinApi.data.pin}</strong>
          </p>
        )}
        <ol className="qr-steps">
          <li>Escanea o código QR coa cámara do móbil.</li>
          <li>Toca o número da túa estaxe.</li>
          <li>Introduce o PIN{showPin ? '' : ' que che dea o secretario'} e preme «Entrar».</li>
        </ol>
      </div>
    </section>
  );
}
