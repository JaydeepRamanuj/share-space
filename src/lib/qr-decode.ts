/**
 * Decode a QR code from a camera frame, on the device. Nothing here sends data anywhere.
 * Uses the browser's BarcodeDetector where it supports QR codes (Chrome on Android/macOS),
 * otherwise jsQR, loaded only when the scanner opens.
 */

/** The few BarcodeDetector members we use; TypeScript's DOM lib doesn't declare it yet. */
interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<Array<{ rawValue: string }>>;
}
interface BarcodeDetectorCtor {
  new (options: { formats: string[] }): BarcodeDetectorLike;
  getSupportedFormats(): Promise<string[]>;
}

/** Longest side, in pixels, a frame is scaled down to before jsQR reads it. */
const MAX_SIDE = 640;

export type QrDecoder = (video: HTMLVideoElement) => Promise<string | null>;

export async function createQrDecoder(): Promise<QrDecoder> {
  const Ctor = (globalThis as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  if (Ctor) {
    try {
      const formats = await Ctor.getSupportedFormats();
      if (formats.includes("qr_code")) {
        const detector = new Ctor({ formats: ["qr_code"] });
        return async (video) => {
          const codes = await detector.detect(video);
          return codes[0]?.rawValue ?? null;
        };
      }
    } catch {
      // Fall through to jsQR.
    }
  }

  const { default: jsQR } = await import("jsqr");
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("no_canvas");
  return async (video) => {
    const w = video.videoWidth;
    const h = video.videoHeight;
    if (!w || !h) return null;
    const scale = Math.min(1, MAX_SIDE / Math.max(w, h));
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const code = jsQR(image.data, image.width, image.height, { inversionAttempts: "dontInvert" });
    return code?.data ?? null;
  };
}

export type CameraError = "unsupported" | "denied" | "not_found" | "failed";

/** Map a getUserMedia failure to what we tell the user. */
export function cameraErrorKind(err: unknown): CameraError {
  const name = err instanceof Error || (typeof DOMException !== "undefined" && err instanceof DOMException)
    ? (err as Error).name
    : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "denied";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "not_found";
  if (name === "NotSupportedError" || name === "TypeError") return "unsupported";
  return "failed";
}

export const CAMERA_ERROR_TEXT: Record<CameraError, string> = {
  unsupported: "This browser can't use the camera here. Paste the link instead.",
  denied: "Camera access is blocked. Allow it in your browser's site settings, or paste the link instead.",
  not_found: "No camera found on this device. Paste the link instead.",
  failed: "Couldn't start the camera. Paste the link instead.",
};
