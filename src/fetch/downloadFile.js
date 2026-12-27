const fs = require('fs');
const path = require('path');

function validateDownloadName(value, transport) {
  const name = String(value || '');
  if (
    !name ||
    name === '.' ||
    name === '..' ||
    path.posix.basename(name) !== name ||
    path.win32.basename(name) !== name
  ) {
    throw new Error(`${transport} listing contains an unsafe member name.`);
  }
  return name;
}

async function downloadCompleteFile(destination, expectedSize, download) {
  const stagingDir = fs.mkdtempSync(path.join(path.dirname(destination), '.zeus-download-'));
  const stagingFile = path.join(stagingDir, 'data');
  try {
    await download(stagingFile);
    if (Number.isSafeInteger(expectedSize) && expectedSize >= 0) {
      const actualSize = fs.statSync(stagingFile).size;
      if (actualSize !== expectedSize) {
        throw new Error(
          `Download size mismatch: expected ${expectedSize} bytes, received ${actualSize}.`
        );
      }
    }
    fs.renameSync(stagingFile, destination);
  } finally {
    fs.rmSync(stagingFile, { force: true });
    fs.rmdirSync(stagingDir);
  }
}

module.exports = { downloadCompleteFile, validateDownloadName };
