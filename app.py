"""
Malicious QR Code Detection — Flask Backend
Loads trained Custom CNN and MobileNetV2 models and serves predictions
via a REST API. Also serves the frontend static files.
"""

import os
import io
import numpy as np
from flask import Flask, request, jsonify, render_template, send_from_directory
from PIL import Image

app = Flask(__name__, static_folder="static", template_folder="templates")
app.config["MAX_CONTENT_LENGTH"] = 10 * 1024 * 1024  # 10 MB max upload

# ── Model Loading ───────────────────────────────────────────────────────────
MODEL_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "models")
IMG_SIZE = (224, 224)

cnn_model = None
mobilenet_model = None


def load_models():
    """Load both models at startup. Gracefully handles missing files."""
    global cnn_model, mobilenet_model

    try:
        import tensorflow as tf

        cnn_path = os.path.join(MODEL_DIR, "best_cnn_model.h5")
        mobilenet_path = os.path.join(MODEL_DIR, "best_mobilenet_model.h5")

        if os.path.exists(cnn_path):
            cnn_model = tf.keras.models.load_model(cnn_path)
            print(f"[OK] Custom CNN model loaded from {cnn_path}")
        else:
            print(f"[WARN] CNN model not found at {cnn_path}")

        if os.path.exists(mobilenet_path):
            mobilenet_model = tf.keras.models.load_model(mobilenet_path)
            print(f"[OK] MobileNetV2 model loaded from {mobilenet_path}")
        else:
            print(f"[WARN] MobileNetV2 model not found at {mobilenet_path}")

    except ImportError:
        print("[WARN] TensorFlow not installed. Running in demo mode.")
    except Exception as e:
        print(f"[ERROR] Error loading models: {e}")


# ── Image Preprocessing ────────────────────────────────────────────────────

def preprocess_image(image_bytes: bytes) -> np.ndarray:
    """
    Preprocess an uploaded image for model inference.
    - Resize to 224×224
    - Convert to RGB
    - Normalize pixel values to [0, 1]
    - Add batch dimension
    """
    img = Image.open(io.BytesIO(image_bytes))
    img = img.convert("RGB")
    img = img.resize(IMG_SIZE, Image.LANCZOS)
    arr = np.array(img, dtype=np.float32) / 255.0
    return np.expand_dims(arr, axis=0)  # shape: (1, 224, 224, 3)


# ── Routes ──────────────────────────────────────────────────────────────────

@app.route("/")
def index():
    """Serve the main frontend page."""
    return render_template("index.html")


@app.route("/predict", methods=["POST"])
def predict():
    """
    Accept an uploaded QR code image and return predictions
    from both models.
    """
    if "file" not in request.files:
        return jsonify({"error": "No file uploaded"}), 400

    file = request.files["file"]
    if file.filename == "":
        return jsonify({"error": "No file selected"}), 400

    # Validate file type
    allowed_ext = {".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp"}
    ext = os.path.splitext(file.filename)[1].lower()
    if ext not in allowed_ext:
        return jsonify({"error": f"Invalid file type '{ext}'. Upload an image file."}), 400

    try:
        image_bytes = file.read()
        processed = preprocess_image(image_bytes)
    except Exception as e:
        return jsonify({"error": f"Failed to process image: {str(e)}"}), 400

    results = {}

    # ── Custom CNN Prediction ──
    if cnn_model is not None:
        try:
            raw = float(cnn_model.predict(processed, verbose=0)[0][0])
            results["cnn"] = {
                "label": "MALICIOUS" if raw > 0.5 else "BENIGN",
                "confidence": round((raw if raw > 0.5 else 1 - raw) * 100, 2),
                "raw_score": round(raw, 6),
                "available": True,
            }
        except Exception as e:
            results["cnn"] = {"available": False, "error": str(e)}
    else:
        results["cnn"] = {"available": False, "error": "Model not loaded"}

    # ── MobileNetV2 Prediction ──
    if mobilenet_model is not None:
        try:
            raw = float(mobilenet_model.predict(processed, verbose=0)[0][0])
            results["mobilenet"] = {
                "label": "MALICIOUS" if raw > 0.5 else "BENIGN",
                "confidence": round((raw if raw > 0.5 else 1 - raw) * 100, 2),
                "raw_score": round(raw, 6),
                "available": True,
            }
        except Exception as e:
            results["mobilenet"] = {"available": False, "error": str(e)}
    else:
        results["mobilenet"] = {"available": False, "error": "Model not loaded"}

    # If both models are unavailable, return demo results
    if not results.get("cnn", {}).get("available") and not results.get("mobilenet", {}).get("available"):
        # Demo mode — simulate predictions
        np.random.seed(hash(image_bytes[:100]) % 2**32)
        demo_raw_cnn = np.random.random() * 0.3 if np.random.random() > 0.5 else 0.7 + np.random.random() * 0.3
        demo_raw_mob = np.random.random() * 0.3 if demo_raw_cnn < 0.5 else 0.6 + np.random.random() * 0.4

        results["cnn"] = {
            "label": "MALICIOUS" if demo_raw_cnn > 0.5 else "BENIGN",
            "confidence": round((demo_raw_cnn if demo_raw_cnn > 0.5 else 1 - demo_raw_cnn) * 100, 2),
            "raw_score": round(float(demo_raw_cnn), 6),
            "available": True,
            "demo": True,
        }
        results["mobilenet"] = {
            "label": "MALICIOUS" if demo_raw_mob > 0.5 else "BENIGN",
            "confidence": round((demo_raw_mob if demo_raw_mob > 0.5 else 1 - demo_raw_mob) * 100, 2),
            "raw_score": round(float(demo_raw_mob), 6),
            "available": True,
            "demo": True,
        }
        results["demo_mode"] = True

    return jsonify(results)


@app.route("/health")
def health():
    """Health check endpoint."""
    return jsonify({
        "status": "ok",
        "cnn_loaded": cnn_model is not None,
        "mobilenet_loaded": mobilenet_model is not None,
    })


# ── Entry Point ─────────────────────────────────────────────────────────────

if __name__ == "__main__":
    print("[*] Loading models...")
    load_models()
    print("[*] Starting server on http://localhost:5000")
    app.run(debug=True, host="0.0.0.0", port=5000)
