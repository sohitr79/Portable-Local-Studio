import React, { useCallback, useEffect, useRef, useState } from "react";
import { Brush, Eraser, ScanFace, Trash2 } from "lucide-react";
import { detectFaces, hasProtectedPixels, loadImage, paintFaceProtection, PROTECT_COLOR } from "../utils/faceMask";

/**
 * Shows the base image with an editable "protected area" overlay (green = keep unchanged).
 * The overlay canvas is exposed through `protectCanvasRef` at the exact generation size.
 */
function MaskEditor({ imageSrc, width, height, protectCanvasRef, disabled = false }) {
  const canvasRef = useRef(null);
  const drawingRef = useRef(false);
  const lastPointRef = useRef(null);
  const [tool, setTool] = useState("protect");
  const [brushSize, setBrushSize] = useState(32);
  const [status, setStatus] = useState({ state: "idle", message: "" });

  const runDetection = useCallback(async () => {
    const canvas = canvasRef.current;
    if (!canvas || !imageSrc) return;
    setStatus({ state: "busy", message: "Detecting faces..." });
    try {
      const img = await loadImage(imageSrc);
      const faces = await detectFaces(img);
      canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
      paintFaceProtection(canvas, faces, img.naturalWidth, img.naturalHeight);
      setStatus(faces.length
        ? { state: "ok", message: `${faces.length} face${faces.length === 1 ? "" : "s"} protected. Use the brush to adjust.` }
        : { state: "warn", message: "No face found. Paint over the face with the Protect brush." });
    } catch (err) {
      console.error("Face detection failed:", err);
      setStatus({ state: "warn", message: "Face detection is unavailable. Paint over the face with the Protect brush." });
    }
  }, [imageSrc]);

  useEffect(() => {
    if (protectCanvasRef) protectCanvasRef.current = canvasRef.current;
  }, [protectCanvasRef, width, height]);

  useEffect(() => {
    runDetection();
  }, [runDetection, width, height]);

  const toCanvasPoint = (event) => {
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
      scale: canvas.width / rect.width,
    };
  };

  const paintTo = (point) => {
    const ctx = canvasRef.current.getContext("2d");
    const from = lastPointRef.current || point;
    ctx.save();
    ctx.globalCompositeOperation = tool === "erase" ? "destination-out" : "source-over";
    ctx.strokeStyle = PROTECT_COLOR;
    ctx.lineWidth = brushSize * point.scale;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(point.x, point.y);
    ctx.stroke();
    ctx.restore();
    lastPointRef.current = point;
  };

  const handlePointerDown = (event) => {
    if (disabled) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drawingRef.current = true;
    lastPointRef.current = null;
    paintTo(toCanvasPoint(event));
  };

  const handlePointerMove = (event) => {
    if (!drawingRef.current) return;
    paintTo(toCanvasPoint(event));
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
    lastPointRef.current = null;
    if (status.state === "warn" && hasProtectedPixels(canvasRef.current)) {
      setStatus({ state: "ok", message: "Protected area updated." });
    }
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
    setStatus({ state: "warn", message: "Protected area cleared. The whole image will be repainted." });
  };

  const statusColor = status.state === "warn"
    ? "var(--md-sys-color-error)"
    : "var(--md-sys-color-outline)";

  return (
    <div className="mask-editor">
      <div className="mask-editor-stage" style={{ aspectRatio: `${width} / ${height}`, width: `min(100%, ${Math.round((420 * width) / height)}px)` }}>
        <img src={imageSrc} alt="Base" className="mask-editor-image" draggable={false} />
        <canvas
          ref={canvasRef}
          width={width}
          height={height}
          className="mask-editor-canvas"
          style={{ cursor: disabled ? "not-allowed" : "crosshair" }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        />
      </div>
      <div className="mask-editor-toolbar">
        <button type="button" className={`m3-btn ${tool === "protect" ? "m3-btn-tonal" : "m3-btn-outlined"}`} onClick={() => setTool("protect")} disabled={disabled} title="Paint areas to keep unchanged">
          <Brush size={14} />
          <span>Protect</span>
        </button>
        <button type="button" className={`m3-btn ${tool === "erase" ? "m3-btn-tonal" : "m3-btn-outlined"}`} onClick={() => setTool("erase")} disabled={disabled} title="Remove protection">
          <Eraser size={14} />
          <span>Erase</span>
        </button>
        <button type="button" className="m3-btn m3-btn-outlined" onClick={runDetection} disabled={disabled || status.state === "busy"} title="Detect faces again">
          <ScanFace size={14} />
          <span>Auto-detect</span>
        </button>
        <button type="button" className="m3-btn m3-btn-outlined" onClick={handleClear} disabled={disabled} title="Clear protected area">
          <Trash2 size={14} />
        </button>
        <label className="mask-editor-brush">
          <span>Brush</span>
          <input type="range" min="4" max="96" step="2" value={brushSize} onChange={(e) => setBrushSize(parseInt(e.target.value, 10))} disabled={disabled} />
        </label>
      </div>
      <div style={{ fontSize: "0.72rem", color: statusColor }}>
        {status.message || "Green areas stay unchanged."}
      </div>
    </div>
  );
}

export default MaskEditor;
