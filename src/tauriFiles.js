import { invoke } from "@tauri-apps/api/core";

export function isTauriRuntime() {
  return Boolean(window.__TAURI_INTERNALS__);
}

export async function localPdfToObjectUrl(filePath) {
  if (!filePath || !isTauriRuntime()) return null;

  const bytes = await invoke("read_binary_file", { path: filePath });
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return URL.createObjectURL(new Blob([data], { type: "application/pdf" }));
}
