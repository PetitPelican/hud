// Visionneuse plein écran pour les images jointes (dans le fil ou avant envoi) :
// agrandir, zoomer, copier dans le presse-papiers, télécharger, naviguer au clavier.
import { useEffect, useState } from "react";

export type LightboxImage = {
  src: string;
  name?: string;
};

async function copyImageToClipboard(src: string): Promise<boolean> {
  if (!navigator.clipboard || typeof ClipboardItem === "undefined") return false;
  const res = await fetch(src);
  const blob = await res.blob();
  // Le presse-papiers Windows/Chromium n'accepte souvent que image/png : on convertit via canvas si besoin.
  let pngBlob: Blob = blob;
  if (blob.type !== "image/png") {
    const bmp = await createImageBitmap(blob);
    const canvas = document.createElement("canvas");
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return false;
    ctx.drawImage(bmp, 0, 0);
    bmp.close();
    pngBlob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("conversion PNG impossible"))), "image/png"),
    );
  }
  await navigator.clipboard.write([new ClipboardItem({ "image/png": pngBlob })]);
  return true;
}

export function ImageLightbox({
  images,
  startIndex = 0,
  onClose,
}: {
  images: LightboxImage[];
  startIndex?: number;
  onClose: () => void;
}) {
  const [idx, setIdx] = useState(Math.max(0, Math.min(images.length - 1, startIndex)));
  const [zoom, setZoom] = useState(false);
  const [copied, setCopied] = useState<"idle" | "ok" | "err">("idle");
  const cur = images[idx];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowRight" && images.length > 1) {
        setIdx((i) => (i + 1) % images.length);
        setZoom(false);
      } else if (e.key === "ArrowLeft" && images.length > 1) {
        setIdx((i) => (i - 1 + images.length) % images.length);
        setZoom(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [images.length, onClose]);

  if (!cur) return null;

  const doCopy = async () => {
    try {
      const ok = await copyImageToClipboard(cur.src);
      setCopied(ok ? "ok" : "err");
    } catch {
      setCopied("err");
    }
    setTimeout(() => setCopied("idle"), 1800);
  };

  return (
    <div
      role="dialog"
      aria-label={cur.name ?? "Aperçu de l'image"}
      className="fixed inset-0 z-50 flex flex-col bg-black/85 backdrop-blur-sm"
      onMouseDown={onClose}
    >
      {/* Barre d'actions en haut */}
      <div
        className="flex shrink-0 items-center justify-between gap-3 px-4 py-3 text-sm text-white/90"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="min-w-0 truncate font-medium">
          {cur.name ?? "Image"}
          {images.length > 1 && <span className="ml-2 text-xs text-white/55 tabular-nums">{idx + 1} / {images.length}</span>}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setZoom((z) => !z)}
            className="rounded-lg border border-white/15 bg-white/10 px-2.5 py-1.5 text-xs hover:bg-white/20"
          >
            {zoom ? "Ajuster" : "Zoom 100 %"}
          </button>
          <button
            type="button"
            onClick={() => void doCopy()}
            className="rounded-lg border border-white/15 bg-white/10 px-2.5 py-1.5 text-xs hover:bg-white/20"
          >
            {copied === "ok" ? "Copié ✓" : copied === "err" ? "Échec copie" : "Copier"}
          </button>
          <a
            href={cur.src}
            download={cur.name ?? "image.png"}
            className="rounded-lg border border-white/15 bg-white/10 px-2.5 py-1.5 text-xs hover:bg-white/20"
          >
            Télécharger
          </a>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="grid h-8 w-8 place-items-center rounded-lg border border-white/15 bg-white/10 hover:bg-white/20"
          >
            ×
          </button>
        </div>
      </div>

      {/* Zone centrale */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-auto p-4">
        {images.length > 1 && (
          <button
            type="button"
            aria-label="Image précédente"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={() => (setIdx((i) => (i - 1 + images.length) % images.length), setZoom(false))}
            className="fixed left-4 z-10 grid h-10 w-10 place-items-center rounded-full border border-white/15 bg-black/60 text-lg text-white hover:bg-black/85"
          >
            ‹
          </button>
        )}
        <img
          src={cur.src}
          alt={cur.name ?? "image"}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={() => setZoom((z) => !z)}
          className={
            zoom
              ? "max-w-none cursor-zoom-out rounded-lg shadow-2xl"
              : "max-h-[84dvh] max-w-[90vw] cursor-zoom-in rounded-lg object-contain shadow-2xl"
          }
        />
        {images.length > 1 && (
          <button
            type="button"
            aria-label="Image suivante"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={() => (setIdx((i) => (i + 1) % images.length), setZoom(false))}
            className="fixed right-4 z-10 grid h-10 w-10 place-items-center rounded-full border border-white/15 bg-black/60 text-lg text-white hover:bg-black/85"
          >
            ›
          </button>
        )}
      </div>
    </div>
  );
}
