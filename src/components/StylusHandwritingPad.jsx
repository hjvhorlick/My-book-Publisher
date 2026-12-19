import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check, Eraser, LoaderCircle, PenTool, RotateCcw, Sparkles, Undo2, X
} from 'lucide-react';
import { apiRequest } from '../api/client';

const SPEED_OPTIONS = [
  { id: 'fast', label: 'Fast (0.7s)', ms: 700 },
  { id: 'normal', label: 'Normal (1.1s)', ms: 1100 },
  { id: 'relaxed', label: 'Relaxed (1.8s)', ms: 1800 }
];

const CANVAS_HEIGHT = 180;
const EXPORT_PADDING = 22;
const EXPORT_MAX_WIDTH = 1400;
const EXPORT_MAX_HEIGHT = 480;

function drawRuledGuides(ctx, width, height) {
  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Subtle horizontal writing rules
  ctx.strokeStyle = '#E7E0D5';
  ctx.lineWidth = 1;
  const lineStep = 44;
  for (let y = 52; y < height - 10; y += lineStep) {
    ctx.beginPath();
    ctx.moveTo(16, y);
    ctx.lineTo(width - 16, y);
    ctx.stroke();
  }

  // Soft baseline highlight
  ctx.strokeStyle = '#D6C8B4';
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(16, 52 + lineStep);
  ctx.lineTo(width - 16, 52 + lineStep);
  ctx.stroke();
  ctx.setLineDash([]);

  // Subtle left margin rule
  ctx.strokeStyle = 'rgba(180, 83, 9, 0.22)';
  ctx.beginPath();
  ctx.moveTo(28, 12);
  ctx.lineTo(28, height - 12);
  ctx.stroke();
  ctx.restore();
}

function strokeWidthFromPressure(pressure, pointerType) {
  const base = pointerType === 'pen' ? 2.4 : 2.9;
  const p = typeof pressure === 'number' && pressure > 0 ? pressure : 0.5;
  return Math.max(1.5, Math.min(5.2, base * (0.55 + p * 0.95)));
}

function renderStrokes(ctx, strokes, activeStroke = null) {
  const all = activeStroke ? [...strokes, activeStroke] : strokes;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#1C1917';
  ctx.fillStyle = '#1C1917';

  for (const stroke of all) {
    const pts = stroke.points;
    if (!pts || pts.length === 0) continue;
    if (pts.length === 1) {
      ctx.beginPath();
      ctx.arc(pts[0].x, pts[0].y, Math.max(1.2, pts[0].w * 0.55), 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    for (let i = 1; i < pts.length; i += 1) {
      const prev = pts[i - 1];
      const curr = pts[i];
      ctx.lineWidth = (prev.w + curr.w) * 0.5;
      ctx.beginPath();
      ctx.moveTo(prev.x, prev.y);
      const midX = (prev.x + curr.x) * 0.5;
      const midY = (prev.y + curr.y) * 0.5;
      ctx.quadraticCurveTo(prev.x, prev.y, midX, midY);
      ctx.lineTo(curr.x, curr.y);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function exportCroppedPngDataUrl(strokes) {
  if (!strokes.length || typeof document === 'undefined') return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const stroke of strokes) {
    for (const pt of stroke.points) {
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
    }
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;

  const rawW = Math.max(40, (maxX - minX) + EXPORT_PADDING * 2);
  const rawH = Math.max(40, (maxY - minY) + EXPORT_PADDING * 2);
  const scale = Math.min(2, EXPORT_MAX_WIDTH / rawW, EXPORT_MAX_HEIGHT / rawH);

  const offscreen = document.createElement('canvas');
  offscreen.width = Math.max(64, Math.round(rawW * scale));
  offscreen.height = Math.max(64, Math.round(rawH * scale));
  const ctx = offscreen.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, offscreen.width, offscreen.height);

  ctx.scale(scale, scale);
  ctx.translate(-minX + EXPORT_PADDING, -minY + EXPORT_PADDING);
  renderStrokes(ctx, strokes, null);

  return offscreen.toDataURL('image/png');
}

export default function StylusHandwritingPad({
  open = false,
  onInsertText,
  onUndoLast,
  lastInsertedText = '',
  existingContext = '',
  provider = 'auto',
  aiConfigured = false,
  onOpenAiSettings,
  onClose
}) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const strokesRef = useRef([]);
  const activeStrokeRef = useRef(null);
  const pauseTimerRef = useRef(null);
  const countdownRafRef = useRef(null);
  const requestSeqRef = useRef(0);
  const canvasSizeRef = useRef({ width: 640, height: CANVAS_HEIGHT });

  const [hasInk, setHasInk] = useState(false);
  const [penOnly, setPenOnly] = useState(false);
  const [autoInsert, setAutoInsert] = useState(true);
  const [speedId, setSpeedId] = useState('normal');
  const [recognizing, setRecognizing] = useState(false);
  const [countdownPct, setCountdownPct] = useState(0);
  const [previewText, setPreviewText] = useState('');
  const [statusNote, setStatusNote] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [lastRecognizedBy, setLastRecognizedBy] = useState('');

  const currentSpeedMs = SPEED_OPTIONS.find((s) => s.id === speedId)?.ms || 1100;

  const cancelPendingRecognition = useCallback(() => {
    if (pauseTimerRef.current) {
      clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
    if (countdownRafRef.current) {
      cancelAnimationFrame(countdownRafRef.current);
      countdownRafRef.current = null;
    }
    setCountdownPct(0);
  }, []);

  const redrawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { width, height } = canvasSizeRef.current;
    const dpr = typeof window !== 'undefined' ? Math.min(2.5, window.devicePixelRatio || 1) : 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawRuledGuides(ctx, width, height);
    renderStrokes(ctx, strokesRef.current, activeStrokeRef.current);
  }, []);

  const syncCanvasSize = useCallback(() => {
    const canvas = canvasRef.current;
    const wrapper = containerRef.current;
    if (!canvas || !wrapper) return;
    const rect = wrapper.getBoundingClientRect();
    const width = Math.max(260, Math.floor(rect.width || 640));
    const height = CANVAS_HEIGHT;
    const dpr = typeof window !== 'undefined' ? Math.min(2.5, window.devicePixelRatio || 1) : 1;

    canvasSizeRef.current = { width, height };
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    redrawCanvas();
  }, [redrawCanvas]);

  useEffect(() => {
    if (!open) return undefined;
    syncCanvasSize();
    const observer = typeof ResizeObserver !== 'undefined' && containerRef.current
      ? new ResizeObserver(() => syncCanvasSize())
      : null;
    if (observer && containerRef.current) observer.observe(containerRef.current);
    return () => {
      observer?.disconnect();
      cancelPendingRecognition();
    };
  }, [open, syncCanvasSize, cancelPendingRecognition]);

  const clearPad = useCallback((preserveStatus = false) => {
    cancelPendingRecognition();
    requestSeqRef.current += 1;
    strokesRef.current = [];
    activeStrokeRef.current = null;
    setHasInk(false);
    setErrorMsg('');
    if (!preserveStatus) setStatusNote('');
    redrawCanvas();
  }, [cancelPendingRecognition, redrawCanvas]);

  const recognizeNow = useCallback(async () => {
    cancelPendingRecognition();
    if (!aiConfigured) {
      setErrorMsg('Connect OpenAI (ChatGPT) or Google Gemini in API settings to convert handwriting into text.');
      return;
    }
    if (!strokesRef.current.length) return;

    const dataUrl = exportCroppedPngDataUrl(strokesRef.current);
    if (!dataUrl) return;

    const reqId = requestSeqRef.current + 1;
    requestSeqRef.current = reqId;
    const snapshotStrokesCount = strokesRef.current.length;

    setRecognizing(true);
    setErrorMsg('');
    setStatusNote('Reading handwriting…');

    try {
      const response = await apiRequest('/api/ai/recognize-handwriting', {
        method: 'POST',
        body: {
          imageDataUrl: dataUrl,
          existingContext: String(existingContext || '').slice(-200),
          provider: provider === 'groq' ? 'auto' : provider
        }
      });

      if (requestSeqRef.current !== reqId) return;

      const text = String(response?.text || '').trim();
      setLastRecognizedBy(response?.providerName || '');

      if (!text) {
        setStatusNote('No clear letters detected — write a little larger and try again.');
        return;
      }

      if (autoInsert) {
        onInsertText?.(text);
        // Only clear the pad if the user hasn't started writing more strokes during recognition
        if (strokesRef.current.length === snapshotStrokesCount) {
          strokesRef.current = [];
          activeStrokeRef.current = null;
          setHasInk(false);
          redrawCanvas();
        }
        setPreviewText('');
        setStatusNote(`Typed “${text.length > 36 ? `${text.slice(0, 36)}…` : text}”`);
      } else {
        setPreviewText(text);
        setStatusNote('Ready — review below and tap Insert.');
      }
    } catch (err) {
      if (requestSeqRef.current !== reqId) return;
      setErrorMsg(err?.message || 'Could not convert handwriting right now.');
      setStatusNote('');
    } finally {
      if (requestSeqRef.current === reqId) setRecognizing(false);
    }
  }, [aiConfigured, autoInsert, cancelPendingRecognition, existingContext, onInsertText, provider, redrawCanvas]);

  const scheduleAutoRecognition = useCallback(() => {
    cancelPendingRecognition();
    if (!aiConfigured || !strokesRef.current.length) return;
    const startedAt = performance.now();
    const duration = currentSpeedMs;

    const tick = () => {
      const elapsed = performance.now() - startedAt;
      const pct = Math.min(100, (elapsed / duration) * 100);
      setCountdownPct(pct);
      if (elapsed < duration) {
        countdownRafRef.current = requestAnimationFrame(tick);
      }
    };
    countdownRafRef.current = requestAnimationFrame(tick);

    pauseTimerRef.current = setTimeout(() => {
      pauseTimerRef.current = null;
      setCountdownPct(0);
      recognizeNow();
    }, duration);
  }, [aiConfigured, cancelPendingRecognition, currentSpeedMs, recognizeNow]);

  const pointFromEvent = (event) => {
    const rect = canvasRef.current.getBoundingClientRect();
    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
      w: strokeWidthFromPressure(event.pressure, event.pointerType)
    };
  };

  const handlePointerDown = (event) => {
    if (event.button !== undefined && event.button !== 0 && event.pointerType === 'mouse') return;
    if (penOnly && event.pointerType === 'touch') return;
    event.preventDefault();
    cancelPendingRecognition();
    setErrorMsg('');

    try {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {
      // ignore if capture unsupported
    }

    const pt = pointFromEvent(event);
    activeStrokeRef.current = { pointerId: event.pointerId, points: [pt] };
    setHasInk(true);
    redrawCanvas();
  };

  const handlePointerMove = (event) => {
    const stroke = activeStrokeRef.current;
    if (!stroke || stroke.pointerId !== event.pointerId) return;
    event.preventDefault();

    const coalesced = typeof event.getCoalescedEvents === 'function' ? event.getCoalescedEvents() : [event];
    for (const ev of coalesced) {
      const pt = pointFromEvent(ev);
      const last = stroke.points[stroke.points.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 1.1) {
        stroke.points.push(pt);
      }
    }
    redrawCanvas();
  };

  const finishStroke = (event) => {
    const stroke = activeStrokeRef.current;
    if (!stroke || stroke.pointerId !== event.pointerId) return;
    event.preventDefault();
    try {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    } catch {
      // ignore
    }
    strokesRef.current = [...strokesRef.current, stroke];
    activeStrokeRef.current = null;
    redrawCanvas();
    if (aiConfigured) scheduleAutoRecognition();
  };

  const handleUndoStroke = () => {
    cancelPendingRecognition();
    if (!strokesRef.current.length) return;
    strokesRef.current = strokesRef.current.slice(0, -1);
    setHasInk(strokesRef.current.length > 0);
    redrawCanvas();
    if (strokesRef.current.length > 0 && aiConfigured) scheduleAutoRecognition();
  };

  const handleInsertPreview = () => {
    const cleaned = previewText.trim();
    if (!cleaned) return;
    onInsertText?.(cleaned);
    setPreviewText('');
    clearPad(true);
    setStatusNote(`Typed “${cleaned.length > 36 ? `${cleaned.slice(0, 36)}…` : cleaned}”`);
  };

  if (!open) return null;

  return (
    <section
      aria-label="Stylus handwriting pad"
      className="space-y-2.5 rounded-2xl border border-amber-300/80 bg-[#FAF6EE] p-3 shadow-sm dark:border-amber-800/70 dark:bg-[#1E1A14]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-amber-800 text-amber-50">
            <PenTool className="h-3.5 w-3.5" />
          </span>
          <div>
            <h3 className="text-xs font-extrabold uppercase tracking-wide text-stone-800 dark:text-stone-100">
              Stylus Live Write-to-Text
            </h3>
            <p className="text-[10px] text-stone-500 dark:text-stone-400">
              Write naturally — pause briefly and your words type directly into this section.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {lastRecognizedBy && (
            <span className="rounded-full border border-stone-300 bg-white px-2 py-0.5 text-[10px] font-bold text-stone-600 dark:border-stone-600 dark:bg-stone-800 dark:text-stone-300">
              via {lastRecognizedBy}
            </span>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close stylus writing pad"
              className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-200/70 dark:hover:bg-stone-800"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Controls row */}
      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-2 py-1 font-semibold text-stone-700 dark:border-stone-600 dark:bg-stone-800 dark:text-stone-200">
          <input
            type="checkbox"
            checked={autoInsert}
            onChange={(e) => setAutoInsert(e.target.checked)}
            className="accent-amber-800"
          />
          Auto-type into section
        </label>
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-2 py-1 font-semibold text-stone-700 dark:border-stone-600 dark:bg-stone-800 dark:text-stone-200">
          <input
            type="checkbox"
            checked={penOnly}
            onChange={(e) => setPenOnly(e.target.checked)}
            className="accent-amber-800"
          />
          Pen only (palm reject)
        </label>
        <label className="inline-flex items-center gap-1.5 font-semibold text-stone-600 dark:text-stone-300">
          <span>Pause:</span>
          <select
            aria-label="Handwriting recognition pause speed"
            value={speedId}
            onChange={(e) => setSpeedId(e.target.value)}
            className="rounded-lg border border-stone-300 bg-white px-2 py-1 text-[11px] font-bold text-stone-700 dark:border-stone-600 dark:bg-stone-800 dark:text-stone-200"
          >
            {SPEED_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>{opt.label}</option>
            ))}
          </select>
        </label>
      </div>

      {/* Ruled writing surface */}
      <div
        ref={containerRef}
        className="relative overflow-hidden rounded-xl border border-stone-300 bg-white shadow-inner dark:border-stone-600"
      >
        <canvas
          ref={canvasRef}
          role="img"
          aria-label="Handwriting input pad — write words here with a stylus or mouse"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          className="block w-full cursor-crosshair touch-none select-none"
          style={{ height: `${CANVAS_HEIGHT}px` }}
        />
        {!hasInk && !recognizing && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-4 text-center text-sm font-medium text-stone-400">
            Write a word, phrase, or sentence here with your stylus…
          </div>
        )}
        {recognizing && (
          <div className="pointer-events-none absolute right-2.5 top-2.5 inline-flex items-center gap-1.5 rounded-full bg-amber-800 px-2.5 py-1 text-[10px] font-bold text-white shadow">
            <LoaderCircle className="h-3 w-3 animate-spin" />
            Converting…
          </div>
        )}
        {countdownPct > 0 && !recognizing && (
          <div className="absolute bottom-0 left-0 right-0 h-1 bg-stone-200/80">
            <div
              className="h-full bg-amber-700 transition-none"
              style={{ width: `${countdownPct}%` }}
            />
          </div>
        )}
      </div>

      {/* Action buttons */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={!hasInk || recognizing}
            onClick={recognizeNow}
            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-amber-800 px-3 text-xs font-bold text-white transition hover:bg-amber-700 disabled:opacity-40"
          >
            {recognizing ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            Convert now
          </button>
          <button
            type="button"
            disabled={!hasInk}
            onClick={handleUndoStroke}
            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 text-xs font-bold text-stone-700 hover:border-amber-600 disabled:opacity-40 dark:border-stone-600 dark:bg-stone-800 dark:text-stone-200"
          >
            <Undo2 className="h-3.5 w-3.5" />
            Undo stroke
          </button>
          <button
            type="button"
            disabled={!hasInk && !errorMsg}
            onClick={() => clearPad(false)}
            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 text-xs font-bold text-stone-700 hover:border-amber-600 disabled:opacity-40 dark:border-stone-600 dark:bg-stone-800 dark:text-stone-200"
          >
            <Eraser className="h-3.5 w-3.5" />
            Clear
          </button>
        </div>

        {lastInsertedText && onUndoLast && (
          <button
            type="button"
            onClick={onUndoLast}
            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 text-[11px] font-bold text-stone-700 hover:border-rose-500 hover:text-rose-700 dark:border-stone-600 dark:bg-stone-800 dark:text-stone-200"
            title={`Remove last inserted text: "${lastInsertedText}"`}
          >
            <RotateCcw className="h-3 w-3" />
            Undo last typed
          </button>
        )}
      </div>

      {/* Preview mode box */}
      {!autoInsert && previewText && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-300 bg-white p-2.5 dark:border-amber-700 dark:bg-stone-900">
          <input
            type="text"
            value={previewText}
            onChange={(e) => setPreviewText(e.target.value)}
            aria-label="Recognized handwriting preview"
            className="min-w-0 flex-1 rounded-lg border border-stone-300 px-2.5 py-1.5 text-sm text-stone-900 outline-none focus:border-amber-700 dark:border-stone-600 dark:bg-stone-800 dark:text-stone-100"
          />
          <button
            type="button"
            onClick={handleInsertPreview}
            className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-stone-900 px-3 text-xs font-bold text-white hover:bg-stone-700 dark:bg-amber-800"
          >
            <Check className="h-3.5 w-3.5" />
            Insert
          </button>
          <button
            type="button"
            onClick={() => setPreviewText('')}
            className="rounded-lg px-2 py-1 text-xs font-bold text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
          >
            Discard
          </button>
        </div>
      )}

      {/* Status / error / tip */}
      {!aiConfigured && (
        <p className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
          Live handwriting conversion needs OpenAI (ChatGPT) or Google Gemini connected
          {onOpenAiSettings ? (
            <>
              {' '}—{' '}
              <button
                type="button"
                onClick={onOpenAiSettings}
                className="font-extrabold underline underline-offset-2"
              >
                open API settings
              </button>
              .
            </>
          ) : '.'}
        </p>
      )}
      {errorMsg && (
        <p role="alert" className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-[11px] font-semibold text-rose-800 dark:border-rose-800 dark:bg-rose-950/30 dark:text-rose-200">
          {errorMsg}
        </p>
      )}
      {statusNote && !errorMsg && (
        <p role="status" className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
          {statusNote}
        </p>
      )}
      <p className="text-[10px] text-stone-500 dark:text-stone-400">
        Tip: On iPad (Scribble), Windows Ink, or Android S-Pen, you can also write straight inside the text box below.
      </p>
    </section>
  );
}
