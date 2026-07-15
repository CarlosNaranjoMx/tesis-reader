import { useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  Columns2,
  FileUp,
  Link2,
  MessageSquarePlus,
  PanelRightClose,
  RefreshCw,
  Save,
  Trash2
} from "lucide-react";
import PdfPane from "./PdfPane.jsx";
import {
  loadAnnotations,
  mergeSeedAnnotations,
  saveAnnotations,
  seedStats
} from "./annotationStore.js";
import { isTauriRuntime, localPdfToObjectUrl } from "./tauriFiles.js";

const thesisDefault = {
  label: "main.pdf",
  url: "/library/main.pdf"
};

function makeId() {
  return `note-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function normalizePage(value, fallback = 1) {
  const page = Number.parseInt(value, 10);
  return Number.isFinite(page) && page > 0 ? page : fallback;
}

export default function App() {
  const [thesisSource, setThesisSource] = useState(thesisDefault);
  const [thesisPage, setThesisPage] = useState(1);
  const [thesisZoom, setThesisZoom] = useState(0.95);
  const [referencePage, setReferencePage] = useState(1);
  const [referenceZoom, setReferenceZoom] = useState(0.95);
  const [referenceSources, setReferenceSources] = useState({});
  const [referenceStatus, setReferenceStatus] = useState({
    id: "",
    kind: "idle",
    message: ""
  });
  const [annotations, setAnnotations] = useState(() => loadAnnotations());
  const [selectedId, setSelectedId] = useState(null);
  const [isReferenceOpen, setReferenceOpen] = useState(true);
  const [draft, setDraft] = useState({
    title: "",
    body: "",
    quote: "",
    citekey: "",
    referenceLabel: "",
    referencePath: "",
    referencePage: 1
  });

  useEffect(() => {
    saveAnnotations(annotations);
  }, [annotations]);

  const selected = annotations.find((item) => item.id === selectedId) || null;
  const currentPageNotes = annotations
    .filter((item) => item.page === thesisPage)
    .sort((a, b) => a.title.localeCompare(b.title));
  const otherNotes = annotations
    .filter((item) => item.page !== thesisPage)
    .sort((a, b) => a.page - b.page);
  const referenceNoteCount = annotations.filter((item) => item.kind === "reference").length;

  const referenceSource = selected ? referenceSources[selected.id] : null;

  const splitClass = isReferenceOpen ? "reader-grid split" : "reader-grid";

  function loadThesisFile(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    setThesisSource({ label: file.name, url });
    setThesisPage(1);
  }

  function loadReferenceFile(event) {
    const file = event.target.files?.[0];
    if (!file || !selected) return;
    const url = URL.createObjectURL(file);
    setReferenceSources((prev) => ({
      ...prev,
      [selected.id]: { label: file.name, url, auto: false }
    }));
    setReferenceStatus({
      id: selected.id,
      kind: "ok",
      message: "PDF de referencia cargado manualmente."
    });
    setReferencePage(normalizePage(selected.referencePage));
    setReferenceOpen(true);
  }

  function addAnnotation() {
    if (!draft.title.trim()) return;
    const note = {
      id: makeId(),
      page: thesisPage,
      title: draft.title.trim(),
      body: draft.body.trim(),
      quote: draft.quote.trim(),
      citekey: draft.citekey.trim(),
      referenceLabel: draft.referenceLabel.trim() || draft.citekey.trim() || "Referencia",
      referencePath: draft.referencePath.trim(),
      referencePage: normalizePage(draft.referencePage),
      color: "#8bdb81"
    };
    setAnnotations((prev) => [note, ...prev]);
    setSelectedId(note.id);
    setReferencePage(note.referencePage);
    setReferenceOpen(true);
    setDraft({
      title: "",
      body: "",
      quote: "",
      citekey: "",
      referenceLabel: "",
      referencePath: "",
      referencePage: 1
    });
  }

  function removeAnnotation(id) {
    setAnnotations((prev) => prev.filter((item) => item.id !== id));
    if (selectedId === id) setSelectedId(null);
  }

  function syncReferenceAnnotations() {
    setAnnotations((prev) => mergeSeedAnnotations(prev));
  }

  async function loadReferenceFromPath(note, force = false) {
    if (!note?.referencePath) return;

    if (!isTauriRuntime()) {
      setReferenceStatus({
        id: note.id,
        kind: "info",
        message: "En el navegador web carga el PDF manualmente. En Tauri se abre desde la ruta local."
      });
      return;
    }

    if (referenceSources[note.id] && !force) return;

    setReferenceStatus({
      id: note.id,
      kind: "loading",
      message: "Abriendo PDF local desde la ruta registrada..."
    });

    try {
      const url = await localPdfToObjectUrl(note.referencePath);
      if (!url) return;
      setReferenceSources((prev) => {
        const previous = prev[note.id];
        if (previous?.auto && previous.url?.startsWith("blob:")) {
          URL.revokeObjectURL(previous.url);
        }
        return {
          ...prev,
          [note.id]: {
            label: note.referenceLabel || note.citekey || "Referencia",
            url,
            auto: true
          }
        };
      });
      setReferenceStatus({
        id: note.id,
        kind: "ok",
        message: "PDF local cargado desde la ruta registrada."
      });
    } catch (error) {
      setReferenceStatus({
        id: note.id,
        kind: "error",
        message: error instanceof Error ? error.message : String(error)
      });
    }
  }

  function openAnnotation(note) {
    setSelectedId(note.id);
    setThesisPage(note.page);
    setReferencePage(normalizePage(note.referencePage));
    setReferenceOpen(true);
    void loadReferenceFromPath(note);
  }

  const referenceTitle = useMemo(() => {
    if (!selected) return "Referencia";
    return referenceSource?.label || selected.referenceLabel || selected.citekey || "Referencia";
  }, [selected, referenceSource]);

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand">
          <BookOpen size={22} />
          <div>
            <h1>Tesis Reader</h1>
            <p>Anotaciones externas y referencias en panel dividido</p>
          </div>
        </div>
        <div className="header-actions">
          <label className="file-button">
            <FileUp size={17} />
            <span>Cargar tesis</span>
            <input type="file" accept="application/pdf" onChange={loadThesisFile} />
          </label>
          <button className="text-button" onClick={() => setReferenceOpen((value) => !value)}>
            {isReferenceOpen ? <PanelRightClose size={17} /> : <Columns2 size={17} />}
            <span>{isReferenceOpen ? "Ocultar referencia" : "Abrir referencia"}</span>
          </button>
        </div>
      </header>

      <main className={splitClass}>
        <section className="thesis-column">
          <PdfPane
            title={`Tesis: ${thesisSource.label}`}
            sourceUrl={thesisSource.url}
            page={thesisPage}
            onPageChange={setThesisPage}
            zoom={thesisZoom}
            onZoomChange={setThesisZoom}
            emptyTitle="Carga un PDF de tesis"
            emptyBody="Puedes usar el main.pdf sincronizado o seleccionar otro archivo."
          />
        </section>

        <aside className="annotation-rail">
          <div className="rail-header">
            <div>
              <h2>Anotaciones</h2>
              <p>
                Pagina {thesisPage} · {referenceNoteCount} referencias ·{" "}
                {seedStats.referencesWithPdf} PDF locales · {seedStats.referencePagesMatched} con pagina
                sugerida
              </p>
            </div>
            <div className="rail-actions">
              <button
                className="icon-button"
                title="Actualizar referencias generadas"
                onClick={syncReferenceAnnotations}
              >
                <RefreshCw size={16} />
              </button>
              <MessageSquarePlus size={19} />
            </div>
          </div>

          <div className="note-list">
            {currentPageNotes.length ? (
              currentPageNotes.map((note) => (
                <AnnotationCard
                  key={note.id}
                  note={note}
                  selected={selectedId === note.id}
                  onOpen={() => openAnnotation(note)}
                  onDelete={() => removeAnnotation(note.id)}
                />
              ))
            ) : (
              <div className="empty-note">No hay notas en esta pagina.</div>
            )}
          </div>

          <details className="new-note" open>
            <summary>Nueva anotacion</summary>
            <input
              value={draft.title}
              placeholder="Titulo"
              onChange={(event) => setDraft((prev) => ({ ...prev, title: event.target.value }))}
            />
            <textarea
              value={draft.body}
              placeholder="Comentario lateral"
              onChange={(event) => setDraft((prev) => ({ ...prev, body: event.target.value }))}
            />
            <input
              value={draft.quote}
              placeholder="Texto o idea ancla"
              onChange={(event) => setDraft((prev) => ({ ...prev, quote: event.target.value }))}
            />
            <div className="field-row">
              <input
                value={draft.citekey}
                placeholder="citekey"
                onChange={(event) => setDraft((prev) => ({ ...prev, citekey: event.target.value }))}
              />
              <input
                type="number"
                min="1"
                value={draft.referencePage}
                title="Pagina en la referencia"
                onChange={(event) =>
                  setDraft((prev) => ({ ...prev, referencePage: event.target.value }))
                }
              />
            </div>
            <input
              value={draft.referenceLabel}
              placeholder="Etiqueta de referencia"
              onChange={(event) =>
                setDraft((prev) => ({ ...prev, referenceLabel: event.target.value }))
              }
            />
            <input
              value={draft.referencePath}
              placeholder="Ruta local opcional del PDF"
              onChange={(event) =>
                setDraft((prev) => ({ ...prev, referencePath: event.target.value }))
              }
            />
            <button className="primary-button" onClick={addAnnotation}>
              <Save size={16} />
              <span>Guardar</span>
            </button>
          </details>

          <details className="other-notes">
            <summary>Otras paginas ({otherNotes.length})</summary>
            {otherNotes.map((note) => (
              <button key={note.id} className="jump-note" onClick={() => openAnnotation(note)}>
                <span>p. {note.page}</span>
                <strong>{note.title}</strong>
              </button>
            ))}
          </details>
        </aside>

        {isReferenceOpen ? (
          <section className="reference-column">
            <PdfPane
              title={referenceTitle}
              sourceUrl={referenceSource?.url || ""}
              page={referencePage}
              onPageChange={setReferencePage}
              zoom={referenceZoom}
              onZoomChange={setReferenceZoom}
              emptyTitle="Selecciona una anotacion"
              emptyBody="Al hacer click en una nota, carga aqui el PDF de la referencia."
            >
              {selected ? (
                <div className="reference-card">
                  <div className="reference-meta">
                    <span>{selected.citekey || "sin citekey"}</span>
                    <strong>{selected.referenceLabel || "Referencia"}</strong>
                  </div>
                  {selected.referencePath ? (
                    <p className="path-hint">{selected.referencePath}</p>
                  ) : (
                    <p className="path-hint">No hay ruta local registrada para esta referencia.</p>
                  )}
                  {selected.referencePath ? (
                    <div className="page-match">
                      <strong>Pagina sugerida del PDF: {selected.referencePage || 1}</strong>
                      <span>
                        Confianza: {Math.round((selected.referencePageConfidence || 0) * 100)}%
                      </span>
                      {selected.referencePageReason ? <p>{selected.referencePageReason}</p> : null}
                      {selected.referencePageSnippet ? (
                        <blockquote>{selected.referencePageSnippet}</blockquote>
                      ) : null}
                    </div>
                  ) : null}
                  {selected.referencePath ? (
                    <button
                      className="text-button full"
                      onClick={() => loadReferenceFromPath(selected, true)}
                    >
                      <RefreshCw size={16} />
                      <span>Abrir ruta local</span>
                    </button>
                  ) : null}
                  {referenceStatus.id === selected.id && referenceStatus.message ? (
                    <p className={`load-status ${referenceStatus.kind}`}>
                      {referenceStatus.message}
                    </p>
                  ) : null}
                  <label className="file-button compact">
                    <Link2 size={16} />
                    <span>Cargar PDF de referencia</span>
                    <input type="file" accept="application/pdf" onChange={loadReferenceFile} />
                  </label>
                </div>
              ) : null}
            </PdfPane>
          </section>
        ) : null}
      </main>
    </div>
  );
}

function AnnotationCard({ note, selected, onOpen, onDelete }) {
  return (
    <article className={`annotation-card ${selected ? "selected" : ""}`}>
      <button className="annotation-main" onClick={onOpen}>
        <span className="note-dot" style={{ backgroundColor: note.color || "#58a6ff" }} />
        <span className="note-title">{note.title}</span>
        <span className="note-page">p. {note.page}</span>
      </button>
      {note.quote ? <blockquote>{note.quote}</blockquote> : null}
      {note.body ? <p>{note.body}</p> : null}
      <div className="note-footer">
        <span>
          {note.citekey || "sin citekey"}
          {note.referencePath ? " · PDF local" : ""}
          {note.referencePath && note.referencePage ? ` · ref p. ${note.referencePage}` : ""}
        </span>
        <button className="icon-button danger" title="Eliminar" onClick={onDelete}>
          <Trash2 size={15} />
        </button>
      </div>
    </article>
  );
}
