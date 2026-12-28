/** A picture file as a PNG data: address the size of a pose's library picture (720 × 960), the picture whole in it. Throws when it is not a picture. */
export async function pictureAsThumb(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error("bad")); image.src = url; });
    const canvas = document.createElement("canvas");
    canvas.width = 720; canvas.height = 960;
    const w = image.naturalWidth || image.width, h = image.naturalHeight || image.height;
    const s = Math.min(canvas.width / w, canvas.height / h);
    canvas.getContext("2d")!.drawImage(image, (canvas.width - w * s) / 2, (canvas.height - h * s) / 2, w * s, h * s);
    return canvas.toDataURL("image/png");
  } finally { URL.revokeObjectURL(url); }
}
export const PICTURE_TYPES = "image/png,image/jpeg,image/webp,image/gif,image/svg+xml";
