/**
 * Загрузка подложки плана этажа: проверка формата PNG/JPG, чтение data URL
 * и размеров исходного изображения (нужны для привязки разметки помещений).
 */

export const PLAN_IMAGE_MAX_BYTES = 4 * 1024 * 1024;

export function isSupportedPlanImage(file: Pick<File, "type" | "name">): boolean {
  const type = file.type.toLowerCase();
  if (type === "image/png" || type === "image/jpeg" || type === "image/jpg") return true;
  if (type !== "" && !type.startsWith("image/")) return false;
  return /\.(?:png|jpe?g)$/i.test(file.name);
}

export interface LoadedPlanImage {
  dataUrl: string;
  widthPx: number;
  heightPx: number;
}

export function readPlanImageFile(file: File): Promise<LoadedPlanImage> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Не удалось прочитать файл плана."));
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : "";
      if (!dataUrl) {
        reject(new Error("Не удалось прочитать файл плана."));
        return;
      }
      const img = new Image();
      img.onload = () => {
        const widthPx = img.naturalWidth || img.width;
        const heightPx = img.naturalHeight || img.height;
        if (!(widthPx > 0) || !(heightPx > 0)) {
          reject(new Error("Не удалось определить размеры изображения плана."));
          return;
        }
        resolve({ dataUrl, widthPx, heightPx });
      };
      img.onerror = () => reject(new Error("Не удалось открыть изображение плана (нужен PNG или JPG)."));
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}
