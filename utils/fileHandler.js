const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');

const EXPORTS_DIR = path.resolve(__dirname, '..', 'exports');
const LOGS_DIR = path.resolve(__dirname, '..', 'logs');

const ensureDirSync = (dirPath) => {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
};

const safeResolveUnderDir = (baseDir, fileName) => {
  if (typeof fileName !== 'string' || fileName.trim() === '') {
    throw new Error('Invalid file name.');
  }
  const trimmed = fileName.trim();
  if (trimmed !== path.basename(trimmed) || trimmed.includes('..') || trimmed.includes('/') || trimmed.includes('\\')) {
    throw new Error('Unsafe file name: path traversal is not allowed.');
  }
  const resolved = path.resolve(baseDir, trimmed);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error('Unsafe file path resolved outside allowed directory.');
  }
  return resolved;
};

const safeResolveExportPath = (fileName) => safeResolveUnderDir(EXPORTS_DIR, fileName);

const writeReportFile = async (fileName, content) => {
  ensureDirSync(EXPORTS_DIR);
  const filePath = safeResolveExportPath(fileName);
  const buffer = Buffer.from(String(content), 'utf8');
  await fsp.writeFile(filePath, buffer);
  return {
    fileName,
    filePath,
    byteLength: buffer.length,
    encoding: 'utf8',
  };
};

const readReportFile = async (fileName) => {
  const filePath = safeResolveExportPath(fileName);
  const buf = await fsp.readFile(filePath);
  return {
    fileName,
    content: buf.toString('utf8'),
    byteLength: Buffer.byteLength(buf),
    encoding: 'utf8',
  };
};

const appendCallbackLog = (fileName, line, callback) => {
  try {
    ensureDirSync(LOGS_DIR);
    const filePath = safeResolveUnderDir(LOGS_DIR, fileName);
    fs.appendFile(filePath, `${line}\n`, 'utf8', callback);
  } catch (err) {
    if (typeof callback === 'function') {
      callback(err);
    }
  }
};

module.exports = {
  EXPORTS_DIR,
  LOGS_DIR,
  ensureDirSync,
  safeResolveExportPath,
  writeReportFile,
  readReportFile,
  appendCallbackLog,
};
