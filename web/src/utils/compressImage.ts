/**
 * Reduce unha foto no cliente (lado maior <= maxSide px, JPEG) antes de subila ao servidor,
 * para aforrar datos móbiles e tokens de visión. Se o navegador non pode decodificar a imaxe
 * (p. ex. ficheiro de proba mínimo), devolve o ficheiro orixinal.
 */
export async function compressImage(file: File, maxSide = 1500, quality = 0.82): Promise<Blob> {
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') return file;
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('non decodificable'));
      el.src = objectUrl;
    });
    const { naturalWidth: w, naturalHeight: h } = img;
    if (!w || !h) return file;
    const scale = Math.min(1, maxSide / Math.max(w, h));
    const width = Math.max(1, Math.round(w * scale));
    const height = Math.max(1, Math.round(h * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', quality),
    );
    return blob && blob.size > 0 ? blob : file;
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
