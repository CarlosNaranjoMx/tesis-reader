import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, FileText, Loader2, ZoomIn, ZoomOut } from "lucide-react";
import { pdfjsLib } from "./pdf.js";

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export default function PdfPane({
  title,
  sourceUrl,
  page,
  onPageChange,
  zoom,
  onZoomChange,
  emptyTitle,
  emptyBody,
  children
}) {
  const canvasRef = useRef(null);
  const scrollRef = useRef(null);
  const pendingZoomFocusRef = useRef(null);
  const [documentRef, setDocumentRef] = useState(null);
  const [pageCount, setPageCount] = useState(0);
  const [status, setStatus] = useState("idle");
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setDocumentRef(null);
    setPageCount(0);
    setError("");

    if (!sourceUrl) {
      setStatus("idle");
      return;
    }

    setStatus("loading");
    const task = pdfjsLib.getDocument(sourceUrl);

    task.promise
      .then((pdf) => {
        if (cancelled) return;
        setDocumentRef(pdf);
        setPageCount(pdf.numPages);
        setStatus("ready");
        if (page > pdf.numPages) onPageChange(pdf.numPages);
      })
      .catch((err) => {
        if (cancelled) return;
        setStatus("error");
        setError(err?.message || "No se pudo abrir el PDF.");
      });

    return () => {
      cancelled = true;
      task.destroy();
    };
  }, [sourceUrl]);

  useEffect(() => {
    if (!documentRef || !canvasRef.current) return;
    let cancelled = false;
    let renderTask = null;
    const canvas = canvasRef.current;
    const context = canvas.getContext("2d", { alpha: false });

    setStatus("rendering");
    documentRef
      .getPage(clamp(page, 1, documentRef.numPages))
      .then((pdfPage) => {
        if (cancelled) return;
        const viewport = pdfPage.getViewport({ scale: zoom });
        const outputScale = window.devicePixelRatio || 1;

        canvas.width = Math.floor(viewport.width * outputScale);
        canvas.height = Math.floor(viewport.height * outputScale);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        context.setTransform(outputScale, 0, 0, outputScale, 0, 0);
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, viewport.width, viewport.height);

        renderTask = pdfPage.render({ canvasContext: context, viewport });
        return renderTask.promise;
      })
      .then(() => {
        if (!cancelled) setStatus("ready");
      })
      .catch((err) => {
        if (cancelled || err?.name === "RenderingCancelledException") return;
        setStatus("error");
        setError(err?.message || "No se pudo renderizar la pagina.");
      });

    return () => {
      cancelled = true;
      if (renderTask) renderTask.cancel();
    };
  }, [documentRef, page, zoom]);

  const canNavigate = Boolean(documentRef && pageCount);

  function applyZoom(delta, focusEvent = null) {
    const nextZoom = clamp(Number((zoom + delta).toFixed(2)), 0.5, 2.8);
    if (!sourceUrl || nextZoom === zoom) return;

    const scrollEl = scrollRef.current;
    if (scrollEl && focusEvent) {
      const rect = scrollEl.getBoundingClientRect();
      const localX = focusEvent.clientX - rect.left;
      const localY = focusEvent.clientY - rect.top;
      pendingZoomFocusRef.current = {
        localX,
        localY,
        xRatio: (scrollEl.scrollLeft + localX) / Math.max(1, scrollEl.scrollWidth),
        yRatio: (scrollEl.scrollTop + localY) / Math.max(1, scrollEl.scrollHeight)
      };
    }

    onZoomChange(nextZoom);
  }

  useEffect(() => {
    const scrollEl = scrollRef.current;
    if (!scrollEl) return undefined;

    function handleWheel(event) {
      if (!event.ctrlKey) return;
      event.preventDefault();
      const direction = event.deltaY < 0 ? 1 : -1;
      applyZoom(direction * 0.1, event);
    }

    scrollEl.addEventListener("wheel", handleWheel, { passive: false });
    return () => scrollEl.removeEventListener("wheel", handleWheel);
  }, [zoom, sourceUrl, onZoomChange]);

  useLayoutEffect(() => {
    const focus = pendingZoomFocusRef.current;
    const scrollEl = scrollRef.current;
    if (!focus || !scrollEl) return;

    pendingZoomFocusRef.current = null;
    requestAnimationFrame(() => {
      scrollEl.scrollLeft = scrollEl.scrollWidth * focus.xRatio - focus.localX;
      scrollEl.scrollTop = scrollEl.scrollHeight * focus.yRatio - focus.localY;
    });
  }, [zoom]);

  return (
    <section className="pdf-pane">
      <header className="pane-toolbar">
        <div className="pane-title">
          <FileText size={18} />
          <span>{title}</span>
        </div>
        <div className="toolbar-actions">
          <button
            className="icon-button"
            title="Pagina anterior"
            disabled={!canNavigate || page <= 1}
            onClick={() => onPageChange(page - 1)}
          >
            <ChevronLeft size={18} />
          </button>
          <span className="page-indicator">
            {canNavigate ? `${page} / ${pageCount}` : "Sin PDF"}
          </span>
          <button
            className="icon-button"
            title="Pagina siguiente"
            disabled={!canNavigate || page >= pageCount}
            onClick={() => onPageChange(page + 1)}
          >
            <ChevronRight size={18} />
          </button>
          <button
            className="icon-button"
            title="Alejar"
            disabled={!sourceUrl}
            onClick={() => applyZoom(-0.1)}
          >
            <ZoomOut size={17} />
          </button>
          <button
            className="icon-button"
            title="Acercar"
            disabled={!sourceUrl}
            onClick={() => applyZoom(0.1)}
          >
            <ZoomIn size={17} />
          </button>
        </div>
      </header>

      {children}

      <div className="pdf-scroll" ref={scrollRef}>
        {!sourceUrl ? (
          <div className="empty-pane">
            <FileText size={34} />
            <h3>{emptyTitle}</h3>
            <p>{emptyBody}</p>
          </div>
        ) : (
          <>
            {status === "loading" || status === "rendering" ? (
              <div className="render-status">
                <Loader2 size={18} className="spin" />
                <span>{status === "loading" ? "Cargando PDF" : "Renderizando pagina"}</span>
              </div>
            ) : null}
            {error ? <div className="error-banner">{error}</div> : null}
            <canvas ref={canvasRef} className="pdf-canvas" />
          </>
        )}
      </div>
    </section>
  );
}
