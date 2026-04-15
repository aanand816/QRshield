/**
 * Malicious QR Code Detection — Frontend Logic
 * Handles drag-and-drop upload, API calls, and dynamic result rendering.
 */

document.addEventListener("DOMContentLoaded", () => {
  // ── DOM References ────────────────────────────────────────────────────
  const dropZone = document.getElementById("drop-zone");
  const fileInput = document.getElementById("file-input");
  const preview = document.getElementById("preview");
  const previewImage = document.getElementById("preview-image");
  const previewFilename = document.getElementById("preview-filename");
  const previewFilesize = document.getElementById("preview-filesize");
  const analyzeBtn = document.getElementById("analyze-btn");
  const clearBtn = document.getElementById("clear-btn");
  const spinner = document.getElementById("spinner");
  const results = document.getElementById("results");
  const resultsGrid = document.getElementById("results-grid");
  const toast = document.getElementById("toast");

  let selectedFile = null;

  // ── Drop Zone Events ──────────────────────────────────────────────────
  dropZone.addEventListener("click", () => fileInput.click());

  dropZone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropZone.classList.add("drop-zone--active");
  });

  dropZone.addEventListener("dragleave", (e) => {
    e.preventDefault();
    dropZone.classList.remove("drop-zone--active");
  });

  dropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropZone.classList.remove("drop-zone--active");
    const files = e.dataTransfer.files;
    if (files.length > 0) handleFile(files[0]);
  });

  fileInput.addEventListener("change", () => {
    if (fileInput.files.length > 0) handleFile(fileInput.files[0]);
  });

  // ── File Handling ─────────────────────────────────────────────────────
  function handleFile(file) {
    // Validate type
    const validTypes = ["image/png", "image/jpeg", "image/gif", "image/bmp", "image/webp"];
    if (!validTypes.includes(file.type)) {
      showToast("Please upload an image file (PNG, JPG, GIF, BMP, or WebP).");
      return;
    }

    // Validate size (10MB)
    if (file.size > 10 * 1024 * 1024) {
      showToast("File is too large. Maximum size is 10 MB.");
      return;
    }

    selectedFile = file;

    // Show preview
    const reader = new FileReader();
    reader.onload = (e) => {
      previewImage.src = e.target.result;
    };
    reader.readAsDataURL(file);

    previewFilename.textContent = file.name;
    previewFilesize.textContent = formatFileSize(file.size);
    preview.classList.add("preview--visible");

    // Hide previous results
    results.classList.remove("results--visible");
  }

  // ── Analyze Button ────────────────────────────────────────────────────
  analyzeBtn.addEventListener("click", async () => {
    if (!selectedFile) {
      showToast("Please select a QR code image first.");
      return;
    }

    // Show loading state
    analyzeBtn.disabled = true;
    spinner.classList.add("spinner--visible");
    results.classList.remove("results--visible");

    const formData = new FormData();
    formData.append("file", selectedFile);

    try {
      const response = await fetch("/predict", {
        method: "POST",
        body: formData,
      });

      const data = await response.json();

      if (!response.ok) {
        showToast(data.error || "Prediction failed. Please try again.");
        return;
      }

      renderResults(data);
    } catch (err) {
      console.error("Prediction error:", err);
      showToast("Connection error. Make sure the server is running.");
    } finally {
      analyzeBtn.disabled = false;
      spinner.classList.remove("spinner--visible");
    }
  });

  // ── Clear Button ──────────────────────────────────────────────────────
  clearBtn.addEventListener("click", () => {
    selectedFile = null;
    fileInput.value = "";
    preview.classList.remove("preview--visible");
    results.classList.remove("results--visible");
    previewImage.src = "";
  });

  // ── Render Results ────────────────────────────────────────────────────
  function renderResults(data) {
    resultsGrid.innerHTML = "";

    // CNN Result Card
    resultsGrid.appendChild(
      createResultCard("Custom CNN", "99.88% Training Accuracy", data.cnn)
    );

    // MobileNetV2 Result Card
    resultsGrid.appendChild(
      createResultCard("MobileNetV2", "97.07% Training Accuracy", data.mobilenet)
    );

    results.classList.add("results--visible");

    // Animate gauges after render
    requestAnimationFrame(() => {
      document.querySelectorAll(".gauge__circle").forEach((gauge) => {
        const value = gauge.dataset.value || 0;
        gauge.style.setProperty("--gauge-value", value);
      });
    });
  }

  function createResultCard(modelName, modelAccuracy, prediction) {
    const card = document.createElement("div");

    if (!prediction || !prediction.available) {
      card.className = "result-card result-card--unavailable";
      card.innerHTML = `
        <div class="result-card__model-name">${modelName}</div>
        <div class="result-card__unavailable-msg">
          <span>🔒</span>
          <p>Model not loaded.<br><small>${prediction?.error || "Place .h5 file in models/ directory"}</small></p>
        </div>
      `;
      return card;
    }

    const isSafe = prediction.label === "BENIGN";
    const stateClass = isSafe ? "safe" : "danger";
    const gaugeColor = isSafe ? "var(--color-safe)" : "var(--color-danger)";

    card.className = `result-card result-card--${stateClass}`;
    card.innerHTML = `
      <div class="result-card__model-name">${modelName} &middot; ${modelAccuracy}</div>
      <div class="result-card__verdict">
        <div class="gauge">
          <div class="gauge__circle" data-value="${prediction.confidence}" style="--gauge-value: 0; --gauge-color: ${gaugeColor};">
            <div class="gauge__inner">
              <span class="gauge__value">${prediction.confidence}</span>
              <span class="gauge__unit">% conf</span>
            </div>
          </div>
        </div>
        <div>
          <span class="result-card__label-icon">${isSafe ? "✅" : "⚠️"}</span>
          <span class="result-card__label result-card__label--${stateClass}">${prediction.label}</span>
        </div>
      </div>
      <div class="result-card__details">
        <div class="detail">
          <div class="detail__label">Raw Score</div>
          <div class="detail__value">${prediction.raw_score}</div>
        </div>
        <div class="detail">
          <div class="detail__label">Threshold</div>
          <div class="detail__value">0.5</div>
        </div>
        <div class="detail">
          <div class="detail__label">Verdict</div>
          <div class="detail__value">${isSafe ? "Safe to scan" : "Do not scan"}</div>
        </div>
      </div>
    `;

    return card;
  }

  // ── Toast Notifications ───────────────────────────────────────────────
  let toastTimer = null;
  function showToast(message) {
    toast.textContent = message;
    toast.classList.add("toast--visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.remove("toast--visible");
    }, 4000);
  }

  // ── Utilities ─────────────────────────────────────────────────────────
  function formatFileSize(bytes) {
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / (1024 * 1024)).toFixed(2) + " MB";
  }
});
