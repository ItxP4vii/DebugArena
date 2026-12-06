/* eslint-disable no-undef */
// Web Worker for running student Python code safely in the browser via Pyodide.
// Runs in an isolated worker thread so infinite loops can be terminated after 3s
// without freezing the exam UI.

let pyodideReadyPromise = null;

async function ensurePyodide() {
  if (!pyodideReadyPromise) {
    importScripts("https://cdn.jsdelivr.net/pyodide/v0.26.4/full/pyodide.js");
    pyodideReadyPromise = loadPyodide({
      indexURL: "https://cdn.jsdelivr.net/pyodide/v0.26.4/full/",
    });
  }
  return pyodideReadyPromise;
}

self.onmessage = async (event) => {
  const { id, code } = event.data || {};
  try {
    const pyodide = await ensurePyodide();

    const stdoutChunks = [];
    const stderrChunks = [];

    pyodide.setStdout({
      batched: (msg) => stdoutChunks.push(msg),
    });
    pyodide.setStderr({
      batched: (msg) => stderrChunks.push(msg),
    });

    await pyodide.runPythonAsync(String(code ?? ""));

    const stdout = stdoutChunks.join("\n");
    const stderr = stderrChunks.join("\n");

    self.postMessage({
      id,
      ok: true,
      output: stdout,
      stderr,
    });
  } catch (err) {
    self.postMessage({
      id,
      ok: false,
      output: "",
      error: err && err.message ? err.message : String(err),
    });
  }
};
