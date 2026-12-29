# Six images unies, en un seul message (essai de la mosaïque).
import base64, json, struct, sys, zlib


def png(r, g, b, w=300, h=400):
    bloc = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    lignes = (b"\x00" + bytes((r, g, b)) * w) * h
    return b"\x89PNG\r\n\x1a\n" + bloc(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + bloc(b"IDAT", zlib.compress(lignes)) + bloc(b"IEND", b"")


couleurs = [(220, 80, 60), (60, 140, 220), (70, 170, 110), (230, 170, 50), (150, 100, 200), (90, 90, 90)]
# Combien d'images (six), et un nom pour l'envoi.
n = int(sys.argv[1]) if len(sys.argv) > 1 else 6
nom = sys.argv[2] if len(sys.argv) > 2 else "images"
images = [{"mimeType": "image/png", "data": base64.b64encode(png(*c)).decode()} for c in couleurs[:n]]
print(json.dumps({"text": "voici les captures " + nom, "images": images, "clientId": "seed-" + nom}))
