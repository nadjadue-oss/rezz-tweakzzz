'use strict';
// Thin wrappers around child_process. Everything the app runs goes through a
// "runner" so tests and demo mode can swap in a fake Windows.

const { execFile } = require('child_process');

const PS_PREAMBLE =
  "$ProgressPreference='SilentlyContinue'; [Console]::OutputEncoding=[System.Text.Encoding]::UTF8;\n";

function run(cmd, args = [], opts = {}) {
  return new Promise((resolve) => {
    execFile(
      cmd,
      args,
      {
        windowsHide: true,
        encoding: 'utf8',
        maxBuffer: 16 * 1024 * 1024,
        timeout: opts.timeout || 120000,
      },
      (err, stdout, stderr) => {
        let code = 0;
        let extra = '';
        if (err) {
          code = typeof err.code === 'number' ? err.code : 1;
          if (typeof err.code !== 'number') extra = String(err.message || err);
        }
        resolve({ code, stdout: stdout || '', stderr: (stderr || '') + extra });
      }
    );
  });
}

// PowerShell writes errors as CLIXML when run with -EncodedCommand. Turn that
// back into a readable one-liner.
function cleanPsError(text) {
  if (!text) return '';
  if (text.startsWith('#< CLIXML')) {
    const parts = [...text.matchAll(/<S S="Error">([\s\S]*?)<\/S>/g)].map((m) => m[1]);
    text = parts
      .join('')
      .replace(/_x000D__x000A_/g, '\n')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"');
  }
  return text.trim();
}

function createRealRunner() {
  const runner = (cmd, args, opts) => run(cmd, args, opts);
  runner.ps = async (script, opts) => {
    const wrapped =
      PS_PREAMBLE +
      'try {\n' +
      script +
      '\n} catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }';
    const encoded = Buffer.from(wrapped, 'utf16le').toString('base64');
    const res = await run(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-OutputFormat',
        'Text',
        '-EncodedCommand',
        encoded,
      ],
      opts
    );
    res.stderr = cleanPsError(res.stderr);
    return res;
  };
  return runner;
}

module.exports = { run, createRealRunner, cleanPsError };
