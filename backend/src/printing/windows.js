// Envío de datos RAW (ESC/POS) a una impresora instalada en Windows mediante winspool.drv.
// No requiere módulos nativos: usa PowerShell con un helper C# compilado en memoria.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const ES_WINDOWS = process.platform === 'win32';

function ejecutarPowerShell(script, timeoutMs = 20000) {
  return new Promise((resolve) => {
    const encoded = Buffer.from(script, 'utf16le').toString('base64');
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], { windowsHide: true });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => { ps.kill(); resolve({ code: -1, stdout, stderr: 'Tiempo de espera agotado' }); }, timeoutMs);
    ps.stdout.on('data', (d) => (stdout += d.toString('utf8')));
    ps.stderr.on('data', (d) => (stderr += d.toString('utf8')));
    ps.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, stdout, stderr: e.message }); });
    ps.on('close', (code) => { clearTimeout(timer); resolve({ code, stdout: stdout.trim(), stderr: stderr.trim() }); });
  });
}

const psStr = (s) => `'${String(s).replace(/'/g, "''")}'`;

export async function listarImpresoras() {
  if (!ES_WINDOWS) return [];
  const r = await ejecutarPowerShell(
    "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_Printer | Select-Object Name, Default, WorkOffline, PortName | ConvertTo-Json -Compress"
  );
  if (r.code !== 0 || !r.stdout) return [];
  try {
    const data = JSON.parse(r.stdout);
    return (Array.isArray(data) ? data : [data]).map((p) => ({
      nombre: p.Name, predeterminada: !!p.Default, fuera_de_linea: !!p.WorkOffline, puerto: p.PortName,
    }));
  } catch {
    return [];
  }
}

const HELPER = `
$ErrorActionPreference = 'Stop'
if (-not ('RawPrinterPos' -as [type])) {
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class RawPrinterPos {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public class DOCINFOW {
    [MarshalAs(UnmanagedType.LPWStr)] public string pDocName;
    [MarshalAs(UnmanagedType.LPWStr)] public string pOutputFile;
    [MarshalAs(UnmanagedType.LPWStr)] public string pDataType;
  }
  [DllImport("winspool.drv", EntryPoint = "OpenPrinterW", SetLastError = true, CharSet = CharSet.Unicode)]
  public static extern bool OpenPrinter(string src, out IntPtr hPrinter, IntPtr pd);
  [DllImport("winspool.drv", SetLastError = true)] public static extern bool ClosePrinter(IntPtr hPrinter);
  [DllImport("winspool.drv", EntryPoint = "StartDocPrinterW", SetLastError = true, CharSet = CharSet.Unicode)]
  public static extern int StartDocPrinter(IntPtr hPrinter, int level, [In, MarshalAs(UnmanagedType.LPStruct)] DOCINFOW di);
  [DllImport("winspool.drv", SetLastError = true)] public static extern bool EndDocPrinter(IntPtr hPrinter);
  [DllImport("winspool.drv", SetLastError = true)] public static extern bool StartPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.drv", SetLastError = true)] public static extern bool EndPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.drv", SetLastError = true)] public static extern bool WritePrinter(IntPtr hPrinter, byte[] pBytes, int dwCount, out int dwWritten);
  public static string Send(string printer, byte[] bytes) {
    IntPtr h;
    if (!OpenPrinter(printer, out h, IntPtr.Zero)) return "ERROR: no se pudo abrir la impresora (codigo " + Marshal.GetLastWin32Error() + ")";
    try {
      DOCINFOW di = new DOCINFOW();
      di.pDocName = "POS Tienda";
      di.pDataType = "RAW";
      if (StartDocPrinter(h, 1, di) == 0) return "ERROR: StartDocPrinter (codigo " + Marshal.GetLastWin32Error() + ")";
      StartPagePrinter(h);
      int written;
      bool ok = WritePrinter(h, bytes, bytes.Length, out written);
      EndPagePrinter(h);
      EndDocPrinter(h);
      return ok && written > 0 ? "OK:" + written : "ERROR: WritePrinter (codigo " + Marshal.GetLastWin32Error() + ", escritos=" + written + ")";
    } finally { ClosePrinter(h); }
  }
}
"@
}
`;

/**
 * Envía bytes RAW a la impresora. Nunca lanza excepción: retorna { ok, mensaje }.
 */
export async function enviarRaw(nombreImpresora, buffer) {
  if (!nombreImpresora) {
    return { ok: false, sin_impresora: true, mensaje: 'No hay impresora térmica configurada. Configúrela en Configuración > Impresión.' };
  }
  if (!ES_WINDOWS) return { ok: false, mensaje: 'La impresión ESC/POS directa solo está disponible en Windows.' };
  const archivo = path.join(os.tmpdir(), `pos-ticket-${crypto.randomBytes(6).toString('hex')}.bin`);
  fs.writeFileSync(archivo, buffer);
  try {
    const script = `${HELPER}
$printer = ${psStr(nombreImpresora)}
if (-not (Get-CimInstance Win32_Printer | Where-Object { $_.Name -eq $printer })) { [Console]::Out.Write('NO_EXISTE'); exit 0 }
$bytes = [System.IO.File]::ReadAllBytes(${psStr(archivo)})
[Console]::Out.Write([RawPrinterPos]::Send($printer, $bytes))`;
    const r = await ejecutarPowerShell(script);
    if (r.stdout.startsWith('OK')) return { ok: true, mensaje: `Enviado a la impresora (${r.stdout}).` };
    if (r.stdout === 'NO_EXISTE') {
      return { ok: false, sin_impresora: true, mensaje: `La impresora "${nombreImpresora}" no está instalada o conectada en Windows.` };
    }
    return { ok: false, mensaje: r.stdout || r.stderr || 'No se pudo imprimir.' };
  } finally {
    fs.rm(archivo, { force: true }, () => {});
  }
}
