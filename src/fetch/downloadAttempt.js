const fs = require('fs');
const os = require('os');
const path = require('path');
const { downloadCompleteFile } = require('./downloadFile');

const STAGING_PREFIX = '.zeus-fetch-attempt-';

function removeStagingDirectory(stagingDir) {
  const resolved = fs.realpathSync(stagingDir);
  if (resolved !== stagingDir || !path.basename(resolved).startsWith(STAGING_PREFIX)) {
    throw new Error('Invalid staging directory for source transfer cleanup.');
  }
  fs.rmSync(resolved, { recursive: true, force: true });
}

async function stageDownload(signal, download) {
  const root = fs.realpathSync(os.tmpdir());
  const stagingDir = fs.mkdtempSync(path.join(root, STAGING_PREFIX));
  let selected = false;
  try {
    const result = await download(stagingDir);
    signal.throwIfAborted();
    selected = true;
    return { ...result, stagingDir };
  } finally {
    if (!selected) removeStagingDirectory(stagingDir);
  }
}

async function moveDownloadedFiles(stagingDir, destination) {
  fs.mkdirSync(destination, { recursive: true });
  for (const entry of fs.readdirSync(stagingDir, { withFileTypes: true })) {
    const sourceFile = path.join(stagingDir, entry.name);
    const targetFile = path.join(destination, entry.name);
    if (entry.isDirectory()) {
      await moveDownloadedFiles(sourceFile, targetFile);
      continue;
    }
    if (!entry.isFile()) {
      throw new Error('Source transfer produced an unsupported file type.');
    }
    try {
      fs.renameSync(sourceFile, targetFile);
    } catch (error) {
      if (error.code !== 'EXDEV') throw error;
      await downloadCompleteFile(targetFile, undefined, tempFile =>
        fs.promises.copyFile(sourceFile, tempFile)
      );
    }
  }
}

async function promoteDownload(stagingDir, destination) {
  try {
    await moveDownloadedFiles(stagingDir, destination);
  } finally {
    removeStagingDirectory(stagingDir);
  }
}

module.exports = { stageDownload, promoteDownload };
