// Global error boundary — loaded first, no module imports needed.
// Reports unhandled errors to the command log so the user sees them
// instead of silently losing state.

function cadLog(message) {
  try {
    const commandLog = document.getElementById('command-log');
    if (!commandLog) return;
    const line = document.createElement('div');
    line.className = 'cad-error-line';
    line.textContent = message;
    commandLog.appendChild(line);
    // keep the same 4-line limit used by pushCommandLog
    while (commandLog.children.length > 4) {
      commandLog.removeChild(commandLog.firstChild);
    }
  } catch (_) {
    // never throw from inside an error handler
  }
}

window.addEventListener('error', (event) => {
  const msg = event.message || 'Erro desconhecido';
  const file = event.filename ? event.filename.split('/').pop().replace(/\?.*$/, '') : '';
  const loc  = file ? ` (${file}:${event.lineno})` : '';
  console.error('[mach-cad] Erro não capturado:', event.error || msg, loc);
  cadLog(`ERRO: ${msg.slice(0, 80)}${loc}`);
});

window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason;
  const msg = reason instanceof Error ? reason.message : String(reason ?? 'Promise rejeitada');
  console.error('[mach-cad] Promise rejeitada sem handler:', reason);
  cadLog(`ERRO async: ${msg.slice(0, 80)}`);
  event.preventDefault(); // evita ruído adicional no console do navegador
});
