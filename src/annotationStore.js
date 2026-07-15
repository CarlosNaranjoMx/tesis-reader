import { referenceAnnotations, referenceAnnotationStats } from "./referenceAnnotations.generated.js";

const STORAGE_KEY = "tesis-reader.annotations.v1";

const manualSeedAnnotations = [
  {
    id: "alg-lineal-vectores",
    page: 9,
    title: "Vectores como datos de OpenGL",
    body: "Conectar la definicion de vector con GLM y los atributos de vertice del pipeline.",
    quote: "Cada vertice de un modelo 3D es un vector.",
    citekey: "lang1971linear",
    referenceLabel: "Serge Lang - Linear Algebra",
    referencePath: "",
    referencePage: 1,
    color: "#58a6ff"
  },
  {
    id: "interpolacion-lagrange-cap7",
    page: 13,
    title: "Puente con el ejemplo 7.2",
    body: "La curva con tres puntos del capitulo de materiales reutiliza esta interpolacion cuadratica.",
    quote: "Aproximacion de curvas con tres puntos.",
    citekey: "davis1975interpolation",
    referenceLabel: "Davis - Interpolation and Approximation",
    referencePath: "",
    referencePage: 25,
    color: "#f2cc60"
  }
];

export const seedAnnotations = [...manualSeedAnnotations, ...referenceAnnotations];

export const seedStats = {
  manual: manualSeedAnnotations.length,
  references: referenceAnnotationStats.total,
  referencesWithPdf: referenceAnnotationStats.withPdf,
  referencesMissingPdf: referenceAnnotationStats.missingPdf,
  referencePagesMatched: referenceAnnotationStats.pagesMatched,
  referencePagesHighConfidence: referenceAnnotationStats.highConfidencePages,
  generatedAt: referenceAnnotationStats.generatedAt
};

export function mergeSeedAnnotations(annotations) {
  const seedById = new Map(seedAnnotations.map((item) => [item.id, item]));
  const byId = new Map();

  for (const item of annotations) {
    const seed = seedById.get(item.id);
    byId.set(item.id, seed?.kind === "reference" ? seed : item);
  }

  for (const item of seedAnnotations) {
    if (!byId.has(item.id)) {
      byId.set(item.id, item);
    }
  }

  return [...byId.values()];
}

export function loadAnnotations() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return seedAnnotations;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? mergeSeedAnnotations(parsed) : seedAnnotations;
  } catch {
    return seedAnnotations;
  }
}

export function saveAnnotations(annotations) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(annotations));
}
