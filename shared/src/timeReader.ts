/** Resultado dunha lectura automática do cronómetro a partir dunha foto. */
export interface TimeReadResult {
  time: string | null; // formato 'mm:ss.cc' ou null se non lexible
  confidence: number; // 0..1
  raw: string;
  error?: string;
}

/** Interfaz común para lectores de tempo (simulado ou Claude visión). */
export interface TimeReader {
  read(image: Uint8Array, mimeType?: string): Promise<TimeReadResult>;
}
