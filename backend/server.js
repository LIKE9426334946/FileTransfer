const path = require('path');
const fs = require('fs');
const fsp = require('fs/promises');
const express = require('express');
const multer = require('multer');

const app = express();
const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 3002);
const projectRoot = path.resolve(__dirname, '..');
const frontendDirectory = path.join(projectRoot, 'frontend');
const uploadDirectory = path.resolve(
  process.env.UPLOAD_DIR || path.join(projectRoot, 'data', 'uploads')
);

const maxFileSize = 100 * 1024 * 1024;
const maxFilesPerUpload = 20;
const previewableImageExtensions = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.bmp',
  '.avif'
]);

fs.mkdirSync(uploadDirectory, { recursive: true });

function normalizeUploadName(originalName) {
  let name = originalName;

  // Some multipart clients expose UTF-8 filenames as latin1 strings.
  try {
    const decoded = Buffer.from(originalName, 'latin1').toString('utf8');
    if (!decoded.includes('\uFFFD')) {
      name = decoded;
    }
  } catch {
    // Keep the original name when decoding is not possible.
  }

  const baseName = name
    .replace(/\\/g, '/')
    .split('/')
    .pop()
    .replace(/\0/g, '')
    .replace(/[\r\n]/g, '')
    .trim();

  if (!baseName || baseName === '.' || baseName === '..') {
    throw new Error('文件名无效');
  }

  return Array.from(baseName).slice(0, 180).join('');
}

function createAvailableName(originalName) {
  const normalizedName = normalizeUploadName(originalName);
  const extension = path.extname(normalizedName);
  const stem = normalizedName.slice(0, normalizedName.length - extension.length);
  let candidate = normalizedName;
  let copyNumber = 1;

  while (fs.existsSync(path.join(uploadDirectory, candidate))) {
    candidate = `${stem} (${copyNumber})${extension}`;
    copyNumber += 1;
  }

  return candidate;
}

function resolveStoredFile(fileName) {
  if (
    typeof fileName !== 'string' ||
    !fileName ||
    fileName === '.' ||
    fileName === '..' ||
    fileName.includes('/') ||
    fileName.includes('\\') ||
    fileName.includes('\0')
  ) {
    return null;
  }

  const resolvedPath = path.resolve(uploadDirectory, fileName);
  const uploadPrefix = `${uploadDirectory}${path.sep}`;
  return resolvedPath.startsWith(uploadPrefix) ? resolvedPath : null;
}

function isPreviewableImage(fileName) {
  return previewableImageExtensions.has(path.extname(fileName).toLowerCase());
}

const storage = multer.diskStorage({
  destination: (_request, _file, callback) => {
    callback(null, uploadDirectory);
  },
  filename: (_request, file, callback) => {
    try {
      callback(null, createAvailableName(file.originalname));
    } catch (error) {
      callback(error);
    }
  }
});

const upload = multer({
  storage,
  limits: {
    fileSize: maxFileSize,
    files: maxFilesPerUpload
  }
});

app.disable('x-powered-by');

app.get('/api/health', (_request, response) => {
  response.json({ ok: true });
});

app.get('/api/files', async (_request, response, next) => {
  try {
    const entries = await fsp.readdir(uploadDirectory, { withFileTypes: true });
    const files = await Promise.all(
      entries
        .filter((entry) => entry.isFile())
        .map(async (entry) => {
          const stats = await fsp.stat(path.join(uploadDirectory, entry.name));
          return {
            name: entry.name,
            size: stats.size,
            modifiedAt: stats.mtime.toISOString(),
            previewable: isPreviewableImage(entry.name)
          };
        })
    );

    files.sort((left, right) => right.modifiedAt.localeCompare(left.modifiedAt));
    response.json({ files });
  } catch (error) {
    next(error);
  }
});

app.post(
  '/api/files',
  (request, response, next) => {
    upload.array('files', maxFilesPerUpload)(request, response, (error) => {
      if (error) {
        next(error);
        return;
      }

      next();
    });
  },
  (request, response) => {
    if (!request.files?.length) {
      response.status(400).json({ message: '请选择至少一个文件' });
      return;
    }

    response.status(201).json({
      message: `成功上传 ${request.files.length} 个文件`,
      files: request.files.map((file) => ({
        name: file.filename,
        size: file.size
      }))
    });
  }
);

async function downloadStoredFile(request, response, next) {
  const filePath = resolveStoredFile(request.params.fileName);

  if (!filePath) {
    response.status(400).json({ message: '文件名无效' });
    return;
  }

  try {
    const stats = await fsp.stat(filePath);
    if (!stats.isFile()) {
      response.status(404).json({ message: '文件不存在' });
      return;
    }

    response.download(filePath, request.params.fileName, (error) => {
      if (error && !response.headersSent) {
        next(error);
      }
    });
  } catch (error) {
    if (error.code === 'ENOENT') {
      response.status(404).json({ message: '文件不存在' });
      return;
    }
    next(error);
  }
}

// Keep the file name as the final URL segment so plain `wget "URL"` uses it.
app.get('/api/files/download/:fileName', downloadStoredFile);

// Backward-compatible route for download links copied by earlier versions.
app.get('/api/files/:fileName/download', downloadStoredFile);

app.get('/api/files/preview/:fileName', async (request, response, next) => {
  const filePath = resolveStoredFile(request.params.fileName);

  if (!filePath) {
    response.status(400).json({ message: '文件名无效' });
    return;
  }

  if (!isPreviewableImage(request.params.fileName)) {
    response.status(415).json({ message: '该文件类型不支持在线预览' });
    return;
  }

  try {
    const stats = await fsp.stat(filePath);
    if (!stats.isFile()) {
      response.status(404).json({ message: '文件不存在' });
      return;
    }

    response.type(path.extname(filePath));
    response.set('Cache-Control', 'private, max-age=3600');
    response.set('Content-Disposition', 'inline');
    response.set('X-Content-Type-Options', 'nosniff');
    response.sendFile(filePath, (error) => {
      if (error && !response.headersSent) {
        next(error);
      }
    });
  } catch (error) {
    if (error.code === 'ENOENT') {
      response.status(404).json({ message: '文件不存在' });
      return;
    }
    next(error);
  }
});

app.delete('/api/files', async (_request, response, next) => {
  try {
    const entries = await fsp.readdir(uploadDirectory, { withFileTypes: true });
    const fileNames = entries.filter((entry) => entry.isFile()).map((entry) => entry.name);

    const deletedFiles = await Promise.all(
      fileNames.map(async (fileName) => {
        try {
          await fsp.unlink(path.join(uploadDirectory, fileName));
          return true;
        } catch (error) {
          if (error.code === 'ENOENT') return false;
          throw error;
        }
      })
    );
    const deletedCount = deletedFiles.filter(Boolean).length;

    response.json({
      message: deletedCount ? `已清空 ${deletedCount} 个文件` : '服务器中没有需要清空的文件',
      deletedCount
    });
  } catch (error) {
    next(error);
  }
});

app.delete('/api/files/:fileName', async (request, response, next) => {
  const filePath = resolveStoredFile(request.params.fileName);

  if (!filePath) {
    response.status(400).json({ message: '文件名无效' });
    return;
  }

  try {
    await fsp.unlink(filePath);
    response.json({ message: '文件已删除' });
  } catch (error) {
    if (error.code === 'ENOENT') {
      response.status(404).json({ message: '文件不存在' });
      return;
    }
    next(error);
  }
});

app.use(express.static(frontendDirectory));

app.use((request, response) => {
  if (request.path.startsWith('/api/')) {
    response.status(404).json({ message: '接口不存在' });
    return;
  }

  response.status(404).sendFile(path.join(frontendDirectory, 'index.html'));
});

app.use((error, _request, response, _next) => {
  console.error(error);

  if (error instanceof multer.MulterError) {
    if (error.code === 'LIMIT_FILE_SIZE') {
      response.status(413).json({ message: '单个文件不能超过 100 MB' });
      return;
    }

    if (error.code === 'LIMIT_FILE_COUNT') {
      response.status(400).json({ message: '每次最多上传 20 个文件' });
      return;
    }

    response.status(400).json({ message: `上传失败：${error.message}` });
    return;
  }

  response.status(500).json({ message: error.message || '服务器内部错误' });
});

const server = app.listen(port, host, () => {
  console.log(`FileTransfer is running at http://${host}:${port}`);
  console.log(`Upload directory: ${uploadDirectory}`);
});

function shutdown() {
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
