// Re-encodes an image through a canvas. The output is a fresh JPEG made from pixels
// only, so EXIF metadata (GPS location, camera, timestamps) never leaves the device.

const MAX_SIDE = 2400; // plenty to read a passport, keeps files small

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(new Error("This image format isn't supported here. Use JPG, PNG, WebP or PDF."));
    img.src = src;
  });
}

function drawWatermark(ctx: CanvasRenderingContext2D, w: number, h: number, text: string) {
  const size = Math.max(14, Math.round(Math.min(w, h) / 20));
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate(-Math.PI / 7);
  ctx.font = `600 ${size}px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(190, 18, 60, 0.32)";
  ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
  ctx.lineWidth = Math.max(1, size / 14);

  const diag = Math.sqrt(w * w + h * h);
  const stepX = ctx.measureText(text).width + size * 3;
  const stepY = size * 3.5;
  let row = 0;
  for (let y = -diag / 2; y <= diag / 2; y += stepY, row++) {
    const offset = row % 2 === 0 ? 0 : stepX / 2;
    for (let x = -diag / 2 - offset; x <= diag / 2; x += stepX) {
      ctx.strokeText(text, x, y);
      ctx.fillText(text, x, y);
    }
  }
  ctx.restore();
}

export async function reencodeImage(file: Blob, watermark?: string): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    // naturalWidth/Height already follow the EXIF orientation in current browsers
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Your browser can't process images.");

    ctx.fillStyle = "#ffffff"; // transparent PNGs get a white background
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    if (watermark?.trim()) drawWatermark(ctx, w, h, watermark.trim());

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.9),
    );
    if (!blob) throw new Error("Could not process this image.");
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}
