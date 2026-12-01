"""
Reconocer al PERSONAL por la cara, para que sus entradas y salidas no cuenten como clientes.
Se suma al uniforme (empleados.py): alcanza con que una de las dos cosas lo reconozca.

Modelos de OpenCV (sin dependencias nuevas), en modelos/ (no van a git):
  - face_detection_yunet_2023mar.onnx   detecta caras (YuNet)
  - face_recognition_sface_2021dec.onnx vector de 128 números por cara (SFace)
  Se bajan de https://github.com/opencv/opencv_zoo (models/face_detection_yunet y face_recognition_sface).

Personal: caras_personal.json en esta carpeta (no va a git). Por cada empleado se guarda el vector
de la cara y una miniatura de 112x112 (la cara recortada que usa SFace) para que en el hub se vea
qué cara quedó cargada y se pueda quitar una mal tomada. Se carga desde el hub (IA Cámaras -> Calibrar -> Caras del personal):
subiendo fotos de frente o tocando a la persona en la foto de la cámara. Las caras de los clientes
nunca se guardan: se comparan en memoria y se descartan.

Con cámaras de puerta la cara sale chica (25-40 px): para no sacar a un cliente del conteo por
error, una pista se marca como personal recién con 2 coincidencias en cuadros distintos.
"""

from __future__ import annotations

import base64
import json
import logging
import threading
import time
import uuid
from pathlib import Path

import cv2
import numpy as np

log = logging.getLogger("contador")
BASE = Path(__file__).resolve().parent
ARCHIVO = BASE / "caras_personal.json"
DETECTOR = BASE / "modelos" / "face_detection_yunet_2023mar.onnx"
RECONOCEDOR = BASE / "modelos" / "face_recognition_sface_2021dec.onnx"
UMBRAL = 0.47       # coseno de SFace: OpenCV recomienda 0.363; con 0.42 una empleada "aparecía" en todos los
                    # locales (01/12/2026, clientes a 0.45-0.64): más alto = menos clientes confundidos
CARA_MINIMA = 18    # px de ancho: más chica no sirve para reconocer
CARGA_MINIMA = 36   # px de ancho REALES (antes de agrandar) para aceptar una cara al cargar al personal
PUNTAJE_CARGA = 0.80  # confianza de YuNet al cargar: de costado o borrosa da menos


def de_frente(cara) -> bool:
    """La nariz cae entre los dos ojos (de costado queda afuera): con caras de perfil o de espalda
    SFace da una huella genérica que se parece a cualquiera."""
    ojo_der, ojo_izq, nariz = cara[4], cara[6], cara[8]
    izq, der = min(ojo_der, ojo_izq), max(ojo_der, ojo_izq)
    margen = (der - izq) * 0.15
    return der - izq > 0 and izq + margen <= nariz <= der - margen


class Caras:
    """Personal registrado + detector/reconocedor. Una sola instancia para todas las cámaras."""

    _inst: "Caras | None" = None
    _inst_lock = threading.Lock()

    @classmethod
    def compartida(cls) -> "Caras":
        with cls._inst_lock:
            if cls._inst is None:
                cls._inst = Caras()
            return cls._inst

    def __init__(self):
        self.lock = threading.Lock()
        self.disponible = DETECTOR.exists() and RECONOCEDOR.exists()
        if not self.disponible:
            log.warning("caras: faltan los modelos en modelos/ (ver caras.py): no se reconoce al personal por la cara")
            return
        self.detector = cv2.FaceDetectorYN.create(str(DETECTOR), "", (320, 320), 0.6)
        self.reconocedor = cv2.FaceRecognizerSF.create(str(RECONOCEDOR), "")
        self.personal: list[dict] = []
        self.matriz = np.zeros((0, 128), np.float32)  # un vector por fila (varios por empleado)
        self.duenos: list[int] = []                    # fila -> índice en self.personal
        self._mtime = None
        self.cargar()

    # -- personal registrado (caras_personal.json)
    def cargar(self) -> None:
        try:
            mtime = ARCHIVO.stat().st_mtime if ARCHIVO.exists() else None
            if mtime == self._mtime:
                return
            datos = json.loads(ARCHIVO.read_text(encoding="utf-8")) if mtime else []
        except (OSError, ValueError) as e:
            log.error("caras: no se pudo leer %s: %s", ARCHIVO.name, e)
            return
        filas, duenos = [], []
        for i, emp in enumerate(datos):
            for v in emp.get("vectores", []):
                filas.append(np.asarray(v, np.float32))
                duenos.append(i)
        self.personal, self.duenos, self._mtime = datos, duenos, mtime
        self.matriz = np.vstack(filas) if filas else np.zeros((0, 128), np.float32)
        log.info("caras: %d persona(s) del personal, %d vector(es)", len(datos), len(filas))

    def guardar(self) -> None:
        tmp = ARCHIVO.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.personal, ensure_ascii=False), encoding="utf-8")
        tmp.replace(ARCHIVO)
        self._mtime = None
        self.cargar()

    @property
    def activo(self) -> bool:
        return self.disponible and len(self.matriz) > 0

    def lista(self) -> list[dict]:
        with self.lock:
            return [{"id": e["id"], "nombre": e["nombre"], "local": e.get("local") or "", "legajo": e.get("legajo") or "",
                     "vectores": len(e.get("vectores", [])), "alta": e.get("alta"),
                     # una miniatura por cara, en el mismo orden que los vectores (None: cargada antes de guardar fotos)
                     "fotos": self._fotos(e)} for e in self.personal]

    @staticmethod
    def _fotos(emp: dict) -> list:
        n = len(emp.get("vectores", []))
        fotos = list(emp.get("fotos") or [])[-n:] if n else []
        return [None] * (n - len(fotos)) + fotos

    def agregar(self, nombre: str, local: str, vector: np.ndarray, foto: str | None = None, legajo: str = "") -> dict:
        """Suma una cara a un empleado (mismo legajo, o mismo nombre y local = el mismo) o lo crea."""
        nombre, local, legajo = nombre.strip()[:60], local.strip().upper()[:20], str(legajo or "").strip()[:20]
        with self.lock:
            emp = next((e for e in self.personal if legajo and e.get("legajo") == legajo), None) or next(
                (e for e in self.personal
                 if e["nombre"].lower() == nombre.lower() and (e.get("local") or "") == local), None)
            if emp is None:
                emp = {"id": uuid.uuid4().hex[:12], "nombre": nombre, "local": local, "vectores": [],
                       "alta": time.strftime("%Y-%m-%d %H:%M")}
                self.personal.append(emp)
            if legajo:
                emp["legajo"] = legajo
            # La misma foto (o el mismo cuadro de la cámara) dos veces no suma nada y desplaza a las buenas
            if emp["vectores"] and float((np.asarray(emp["vectores"], np.float32) @ vector).max()) > 0.97:
                return {"id": emp["id"], "nombre": emp["nombre"], "vectores": len(emp["vectores"]), "repetida": True}
            fotos = self._fotos(emp)
            emp["vectores"] = (emp["vectores"] + [[round(float(x), 5) for x in vector]])[-12:]
            emp["fotos"] = (fotos + [foto])[-12:]
            self.guardar()
            return {"id": emp["id"], "nombre": emp["nombre"], "vectores": len(emp["vectores"])}

    def editar(self, id_: str, nombre: str, local: str, legajo: str = "") -> bool:
        """Cambia nombre, legajo y local de una persona. Si ya había otra con ese legajo (o mismo
        nombre y local), se juntan en una sola con las caras de las dos (máximo 12, las últimas)."""
        nombre, local, legajo = nombre.strip()[:60], local.strip().upper()[:20], str(legajo or "").strip()[:20]
        with self.lock:
            emp = next((e for e in self.personal if e["id"] == id_), None)
            if emp is None or len(nombre) < 2:
                return False
            otra = next((e for e in self.personal if e is not emp and (
                (legajo and e.get("legajo") == legajo)
                or (not e.get("legajo") and e["nombre"].lower() == nombre.lower() and (e.get("local") or "") == local))), None)
            if otra is not None:
                fotos = self._fotos(otra) + self._fotos(emp)
                emp["vectores"] = (otra.get("vectores", []) + emp.get("vectores", []))[-12:]
                emp["fotos"] = fotos[-12:]
                self.personal = [e for e in self.personal if e is not otra]
            emp["nombre"], emp["local"] = nombre, local
            if legajo:
                emp["legajo"] = legajo
            else:
                emp.pop("legajo", None)
            self.guardar()
            return True

    def quitar_cara(self, id_: str, indice: int) -> bool:
        """Borra UNA cara (vector + miniatura) de un empleado; si era la última, borra al empleado."""
        with self.lock:
            emp = next((e for e in self.personal if e["id"] == id_), None)
            if emp is None or not 0 <= indice < len(emp.get("vectores", [])):
                return False
            fotos = self._fotos(emp)
            del emp["vectores"][indice]
            del fotos[indice]
            emp["fotos"] = fotos
            if not emp["vectores"]:
                self.personal = [e for e in self.personal if e is not emp]
            self.guardar()
            return True

    def quitar(self, id_: str) -> bool:
        with self.lock:
            antes = len(self.personal)
            self.personal = [e for e in self.personal if e["id"] != id_]
            if len(self.personal) == antes:
                return False
            self.guardar()
            return True

    # -- detección y vectores
    def _caras(self, img) -> np.ndarray | None:
        h, w = img.shape[:2]
        with self.lock:
            self.detector.setInputSize((w, h))
            _, caras = self.detector.detect(img)
        return caras

    def _vector(self, img, cara, con_foto: bool = False):
        with self.lock:
            alineada = self.reconocedor.alignCrop(img, cara)
            v = self.reconocedor.feature(alineada).flatten().astype(np.float32)
        v = v / (np.linalg.norm(v) or 1)
        if not con_foto:
            return v
        ok, jpg = cv2.imencode(".jpg", alineada, [cv2.IMWRITE_JPEG_QUALITY, 85])
        return v, (base64.b64encode(jpg.tobytes()).decode() if ok else None)

    def vector_de_foto(self, img) -> tuple:
        """Foto subida desde el hub o recorte de la cámara: la cara más grande.
        (vector, miniatura JPEG en base64, motivo si no hay cara)."""
        if not self.disponible:
            return None, None, "la PC contadora no tiene los modelos de caras"
        if img is None or img.size == 0:
            return None, None, "imagen vacía"
        f = 1.0
        if max(img.shape[:2]) > 1600:  # fotos de celular: achicar
            f = 1600 / max(img.shape[:2])
            img = cv2.resize(img, (int(img.shape[1] * f), int(img.shape[0] * f)))
        elif img.shape[0] < 400:  # recorte chico de la cámara: agrandar para que YuNet la encuentre
            f = 400 / img.shape[0]
            img = cv2.resize(img, (int(img.shape[1] * f), 400), interpolation=cv2.INTER_CUBIC)
        caras = self._caras(img)
        if caras is None or not len(caras):
            return None, None, "no se encontró una cara: usá una foto de frente, con la cara bien visible"
        cara = max(caras, key=lambda c: c[2] * c[3])
        # Una cara chica, de costado o borrosa da una huella genérica: confunde clientes con el personal
        if cara[2] / f < CARGA_MINIMA:
            return None, None, ("la cara se ve muy chica: marcala cuando la persona esté más cerca de la cámara "
                                "o subí una foto de frente")
        if float(cara[14]) < PUNTAJE_CARGA or not de_frente(cara):
            return None, None, "la cara no está de frente: elegí otra foto donde mire a la cámara"
        vector, foto = self._vector(img, cara, con_foto=True)
        return vector, foto, ""

    def en_persona(self, recorte, local: str | None = None) -> tuple[str, float] | None:
        """Busca la cara en el recorte de una persona de la cámara y la compara con el personal DE ESE
        LOCAL (o sin local cargado). Devuelve (nombre, parecido) si coincide; None si no."""
        if not self.activo or recorte is None or recorte.size == 0:
            return None
        local = (local or "").strip().upper()
        with self.lock:
            filas = [i for i, d in enumerate(self.duenos)
                     if not (self.personal[d].get("local") or "") or (self.personal[d].get("local") or "") == local]
        if not filas:
            return None
        cabeza = recorte[: max(8, int(recorte.shape[0] * 0.4))]  # la cara está arriba
        if cabeza.shape[1] < 160:  # agrandar: YuNet no encuentra caras de menos de ~10 px
            f = 160 / cabeza.shape[1]
            cabeza = cv2.resize(cabeza, (160, int(cabeza.shape[0] * f)), interpolation=cv2.INTER_CUBIC)
            minima = CARA_MINIMA * f
        else:
            minima = CARA_MINIMA
        caras = self._caras(cabeza)
        if caras is None or not len(caras):
            return None
        cara = max(caras, key=lambda c: c[2] * c[3])
        if cara[2] < minima or not de_frente(cara):
            return None
        v = self._vector(cabeza, cara)
        sims = self.matriz[filas] @ v
        j = int(np.argmax(sims))
        if sims[j] < UMBRAL:
            return None
        return self.personal[self.duenos[filas[j]]]["nombre"], float(sims[j])
