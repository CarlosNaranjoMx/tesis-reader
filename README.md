# Tesis Reader

Lector experimental para revisar `docs/thesis/main.pdf` con anotaciones externas y referencias abiertas en panel dividido.

## Desarrollo web

```powershell
npm install
npm run dev
```

El comando copia `../docs/thesis/main.pdf`, escanea las referencias y preprocesa los PDFs antes de iniciar Vite.

## Referencias y paginas sugeridas

El preprocesador lee `../docs/thesis/biblio.bib`, busca PDFs en:

- `../docs/papers`
- `../convolution`
- `%USERPROFILE%\Downloads`

Luego extrae texto por pagina con `pdftotext`, lo guarda en `.cache/reference-text` y estima la pagina del PDF donde aparece el tema citado.

```powershell
npm run generate:refs
```

Para fijar rutas locales de PDFs por `citekey`, copia el ejemplo:

```powershell
Copy-Item scripts/reference-path-overrides.example.json scripts/reference-path-overrides.local.json
```

`reference-path-overrides.local.json` esta ignorado por git para no publicar rutas personales.

Si una pagina sugerida necesita ajuste manual, edita:

```text
scripts/reference-page-overrides.json
```

Formato:

```json
{
  "citekey": {
    "page": 12,
    "reason": "Motivo del ajuste manual.",
    "confidence": 0.95
  }
}
```

Despues ejecuta `npm run build` o `npm run tauri build -- --no-bundle`.

## Desarrollo Tauri

Tauri necesita Rust/Cargo en la maquina. Cuando este instalado:

```powershell
npm run tauri dev
```

La version web permite probar el flujo principal aunque Tauri no este instalado.
