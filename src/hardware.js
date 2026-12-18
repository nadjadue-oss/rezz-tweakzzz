'use strict';
// Detects the parts of the PC that decide which tweaks are worth applying.

const DETECT_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
$cpu  = Get-CimInstance Win32_Processor | Select-Object -First 1
$gpus = @(Get-CimInstance Win32_VideoController | ForEach-Object { $_.Name })
$cs   = Get-CimInstance Win32_ComputerSystem
$os   = Get-CimInstance Win32_OperatingSystem
$bat  = @(Get-CimInstance Win32_Battery).Count
$media = 'Unknown'
try {
  $letter = $env:SystemDrive.TrimEnd(':')
  $num = (Get-Partition -DriveLetter $letter).DiskNumber
  $pd = Get-PhysicalDisk | Where-Object { [string]$_.DeviceId -eq [string]$num } | Select-Object -First 1
  if ($pd.BusType -eq 'NVMe') { $media = 'NVMe' }
  elseif ($pd.MediaType -eq 'SSD') { $media = 'SSD' }
  elseif ($pd.MediaType -eq 'HDD') { $media = 'HDD' }
} catch {}
[pscustomobject]@{
  cpu     = [string]$cpu.Name
  cores   = [int]$cpu.NumberOfCores
  threads = [int]$cpu.NumberOfLogicalProcessors
  gpus    = $gpus
  ramBytes = [double]$cs.TotalPhysicalMemory
  model   = ([string]$cs.Manufacturer + ' ' + [string]$cs.Model).Trim()
  os      = [string]$os.Caption
  build   = [int]$os.BuildNumber
  battery = [int]$bat
  disk    = $media
} | ConvertTo-Json -Compress
`;

function vendorOf(name) {
  const n = String(name || '').toLowerCase();
  if (/nvidia|geforce|rtx|gtx|quadro/.test(n)) return 'nvidia';
  if (/amd|radeon|\brx\b/.test(n)) return 'amd';
  if (/intel|uhd|iris/.test(n)) return 'intel';
  return 'unknown';
}

function pickGpu(gpus) {
  const real = gpus.filter((g) => !/basic display|remote|virtual|meta/i.test(g));
  const list = real.length ? real : gpus;
  return (
    list.find((g) => vendorOf(g) === 'nvidia') ||
    list.find((g) => vendorOf(g) === 'amd' && !/graphics$/i.test(g.trim())) ||
    list[0] ||
    'Unknown GPU'
  );
}

function shape(raw) {
  const gpus = [].concat(raw.gpus || []).filter(Boolean);
  const gpuName = pickGpu(gpus);
  const gpuVendor = vendorOf(gpuName);
  const integrated =
    gpuVendor === 'intel' ||
    (gpuVendor === 'amd' && /radeon(\(tm\))? graphics$/i.test(gpuName.trim())) ||
    /vega \d+ graphics|radeon 7\d0m/i.test(gpuName);
  return {
    cpu: String(raw.cpu || 'Unknown CPU').replace(/\s+/g, ' ').trim(),
    cores: raw.cores || 0,
    threads: raw.threads || 0,
    gpuName,
    gpuVendor,
    gpus,
    hasDiscreteGpu: !integrated && gpuVendor !== 'unknown',
    ramGB: Math.round((raw.ramBytes || 0) / 1024 ** 3),
    model: raw.model || '',
    osName: raw.os || 'Windows',
    build: raw.build || 0,
    win11: (raw.build || 0) >= 22000,
    isLaptop: (raw.battery || 0) > 0,
    systemDisk: raw.disk || 'Unknown',
  };
}

function demoHardware() {
  return shape({
    cpu: 'AMD Ryzen 7 5800X3D 8-Core Processor',
    cores: 8,
    threads: 16,
    gpus: ['NVIDIA GeForce RTX 4070'],
    ramBytes: 32 * 1024 ** 3,
    model: 'Custom Desktop (demo)',
    os: 'Microsoft Windows 11 Pro',
    build: 26100,
    battery: 0,
    disk: 'NVMe',
  });
}

async function detectHardware(runner, { demo } = {}) {
  if (demo) return demoHardware();
  try {
    const r = await runner.ps(DETECT_SCRIPT, { timeout: 60000 });
    const json = r.stdout.trim().split(/\r?\n/).pop();
    return shape(JSON.parse(json));
  } catch (e) {
    return shape({ cpu: 'Unknown CPU', gpus: [], ramBytes: 0, os: 'Windows', build: 0 });
  }
}

module.exports = { detectHardware, demoHardware, shape, vendorOf };
