const fileInput = document.querySelector('#file-input');
const chooseButton = document.querySelector('#choose-button');
const uploadButton = document.querySelector('#upload-button');
const refreshButton = document.querySelector('#refresh-button');
const clearButton = document.querySelector('#clear-button');
const dropZone = document.querySelector('#drop-zone');
const selectionPanel = document.querySelector('#selection-panel');
const selectionSummary = document.querySelector('#selection-summary');
const selectionNames = document.querySelector('#selection-names');
const progressPanel = document.querySelector('#progress-panel');
const progressText = document.querySelector('#progress-text');
const progressBar = document.querySelector('#progress-bar');
const fileList = document.querySelector('#file-list');
const emptyState = document.querySelector('#empty-state');
const message = document.querySelector('#message');
const fileRowTemplate = document.querySelector('#file-row-template');
const previewModal = document.querySelector('#preview-modal');
const previewBackdrop = document.querySelector('#preview-backdrop');
const previewClose = document.querySelector('#preview-close');
const previewTitle = document.querySelector('#preview-title');
const previewImage = document.querySelector('#preview-image');
const textEditorModal = document.querySelector('#text-editor-modal');
const textEditorBackdrop = document.querySelector('#text-editor-backdrop');
const textEditorClose = document.querySelector('#text-editor-close');
const textEditorCancel = document.querySelector('#text-editor-cancel');
const textEditorSave = document.querySelector('#text-editor-save');
const textEditorTitle = document.querySelector('#text-editor-title');
const textEditorStatus = document.querySelector('#text-editor-status');
const textEditorInput = document.querySelector('#text-editor-input');

let selectedFiles = [];
let currentFiles = [];
let messageTimer;
let editorState = null;
let editorRequestId = 0;

function formatBytes(bytes) {
  if (bytes === 0) return '0 B';

  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const unitIndex = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1
  );
  const value = bytes / 1024 ** unitIndex;
  return `${value.toFixed(value >= 10 || unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}

function formatDate(isoDate) {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  }).format(new Date(isoDate));
}

function showMessage(text, isError = false) {
  clearTimeout(messageTimer);
  message.textContent = text;
  message.classList.toggle('is-error', isError);
  message.hidden = false;
  messageTimer = setTimeout(() => {
    message.hidden = true;
  }, 5000);
}

function updateSelection(files) {
  selectedFiles = Array.from(files).slice(0, 20);

  if (!selectedFiles.length) {
    selectionPanel.hidden = true;
    return;
  }

  const totalSize = selectedFiles.reduce((sum, file) => sum + file.size, 0);
  selectionSummary.textContent = `已选择 ${selectedFiles.length} 个文件 · ${formatBytes(totalSize)}`;
  selectionNames.textContent = selectedFiles.map((file) => file.name).join('、');
  selectionPanel.hidden = false;
}

async function readError(response) {
  try {
    const data = await response.json();
    return data.message || '操作失败';
  } catch {
    return '操作失败';
  }
}

async function copyText(text) {
  if (navigator.clipboard?.writeText && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Public-IP HTTP pages are not always allowed to use the Clipboard API.
    }
  }

  const textArea = document.createElement('textarea');
  textArea.value = text;
  textArea.setAttribute('readonly', '');
  textArea.style.position = 'fixed';
  textArea.style.left = '-9999px';
  textArea.style.opacity = '0';
  document.body.appendChild(textArea);
  textArea.select();
  textArea.setSelectionRange(0, textArea.value.length);

  const copied = document.execCommand('copy');
  textArea.remove();

  if (!copied) {
    throw new Error('浏览器未允许自动复制，请手动输入 wget 命令');
  }
}

function openPreview(file) {
  const encodedName = encodeURIComponent(file.name);
  previewTitle.textContent = file.name;
  previewImage.alt = file.name;
  previewImage.src = `/api/files/preview/${encodedName}`;
  previewModal.hidden = false;
  document.body.classList.add('modal-open');
  previewClose.focus();
}

function closePreview() {
  if (previewModal.hidden) return;
  previewModal.hidden = true;
  previewImage.removeAttribute('src');
  previewImage.alt = '';
  if (textEditorModal.hidden) {
    document.body.classList.remove('modal-open');
  }
}

function hasUnsavedTextChanges() {
  return Boolean(editorState && textEditorInput.value !== editorState.originalContent);
}

function updateEditorStatus() {
  if (!editorState || textEditorInput.disabled) return;

  const changed = hasUnsavedTextChanges();
  textEditorStatus.textContent = changed ? '有未保存的修改' : '内容已保存';
  textEditorStatus.classList.remove('is-error');
  textEditorStatus.classList.toggle('is-unsaved', changed);
  textEditorSave.disabled = !changed;
}

async function openTextEditor(file) {
  const requestId = ++editorRequestId;
  const encodedName = encodeURIComponent(file.name);

  closePreview();
  editorState = null;
  textEditorTitle.textContent = file.name;
  textEditorStatus.textContent = '正在读取…';
  textEditorStatus.classList.remove('is-error', 'is-unsaved');
  textEditorInput.value = '';
  textEditorInput.disabled = true;
  textEditorSave.disabled = true;
  textEditorModal.hidden = false;
  document.body.classList.add('modal-open');
  textEditorClose.focus();

  try {
    const response = await fetch(`/api/files/text/${encodedName}`, {
      cache: 'no-store'
    });
    if (!response.ok) {
      throw new Error(await readError(response));
    }

    const data = await response.json();
    if (requestId !== editorRequestId || textEditorModal.hidden) return;

    editorState = {
      fileName: file.name,
      modifiedAt: data.modifiedAt,
      originalContent: data.content
    };
    textEditorInput.value = data.content;
    textEditorInput.disabled = false;
    updateEditorStatus();
    textEditorInput.focus();
  } catch (error) {
    if (requestId !== editorRequestId || textEditorModal.hidden) return;
    textEditorStatus.textContent = error.message;
    textEditorStatus.classList.add('is-error');
    showMessage(error.message, true);
  }
}

function closeTextEditor(force = false) {
  if (textEditorModal.hidden) return true;

  if (
    !force &&
    hasUnsavedTextChanges() &&
    !window.confirm('TXT 文件还有未保存的修改，确定关闭吗？')
  ) {
    return false;
  }

  editorRequestId += 1;
  editorState = null;
  textEditorModal.hidden = true;
  textEditorInput.value = '';
  textEditorInput.disabled = true;
  textEditorSave.disabled = true;
  textEditorStatus.classList.remove('is-error', 'is-unsaved');
  if (previewModal.hidden) {
    document.body.classList.remove('modal-open');
  }
  return true;
}

async function saveTextFile() {
  if (!editorState || textEditorInput.disabled || textEditorSave.disabled) return;

  const activeEditorState = editorState;
  const content = textEditorInput.value;
  const encodedName = encodeURIComponent(activeEditorState.fileName);
  textEditorSave.disabled = true;
  textEditorInput.disabled = true;
  textEditorSave.textContent = '保存中';
  textEditorStatus.textContent = '正在保存…';
  textEditorStatus.classList.remove('is-error', 'is-unsaved');
  let saveError = null;

  try {
    const response = await fetch(`/api/files/text/${encodedName}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content,
        expectedModifiedAt: activeEditorState.modifiedAt
      })
    });
    if (!response.ok) {
      throw new Error(await readError(response));
    }

    const data = await response.json();
    if (textEditorModal.hidden || editorState !== activeEditorState) return;

    editorState.originalContent = content;
    editorState.modifiedAt = data.modifiedAt;
    textEditorStatus.textContent = '内容已保存';
    showMessage(data.message || `${editorState.fileName} 已保存`);
    await loadFiles();
  } catch (error) {
    if (textEditorModal.hidden || editorState !== activeEditorState) return;

    saveError = error;
    textEditorStatus.textContent = error.message;
    textEditorStatus.classList.add('is-error');
    showMessage(error.message, true);
  } finally {
    if (!textEditorModal.hidden && editorState === activeEditorState) {
      textEditorInput.disabled = false;
      textEditorSave.textContent = '保存';
      if (saveError) {
        textEditorSave.disabled = !hasUnsavedTextChanges();
      } else {
        updateEditorStatus();
      }
      textEditorInput.focus();
    }
  }
}

function createFileRow(file) {
  const row = fileRowTemplate.content.firstElementChild.cloneNode(true);
  const encodedName = encodeURIComponent(file.name);
  const downloadUrl = new URL(
    `/api/files/download/${encodedName}`,
    window.location.origin
  ).href;
  const wgetCommand = `wget "${downloadUrl}"`;

  row.querySelector('.file-name').textContent = file.name;
  row.querySelector('.file-meta').textContent =
    `${formatBytes(file.size)} · ${formatDate(file.modifiedAt)}`;

  const editButton = row.querySelector('.edit-button');
  if (file.editable) {
    editButton.hidden = false;
    editButton.addEventListener('click', () => openTextEditor(file));
  } else {
    editButton.remove();
  }

  const previewButton = row.querySelector('.preview-button');
  if (file.previewable) {
    previewButton.hidden = false;
    previewButton.addEventListener('click', () => openPreview(file));
  } else {
    previewButton.remove();
  }

  const copyButton = row.querySelector('.copy-button');
  copyButton.addEventListener('click', async () => {
    copyButton.disabled = true;
    copyButton.textContent = '复制中';

    try {
      await copyText(wgetCommand);
      copyButton.textContent = '已复制';
      showMessage(`已复制 ${file.name} 的 wget 命令，可直接粘贴执行`);
    } catch (error) {
      copyButton.textContent = '复制 wget';
      showMessage(error.message, true);
    } finally {
      window.setTimeout(() => {
        if (copyButton.isConnected) {
          copyButton.disabled = false;
          copyButton.textContent = '复制 wget';
        }
      }, 1500);
    }
  });

  const downloadButton = row.querySelector('.download-button');
  downloadButton.href = downloadUrl;
  downloadButton.setAttribute('download', file.name);

  const deleteButton = row.querySelector('.delete-button');
  deleteButton.addEventListener('click', async () => {
    if (!window.confirm(`确定删除“${file.name}”吗？`)) return;

    deleteButton.disabled = true;
    deleteButton.textContent = '删除中';

    try {
      const response = await fetch(`/api/files/${encodedName}`, {
        method: 'DELETE'
      });

      if (!response.ok) {
        throw new Error(await readError(response));
      }

      showMessage(`已删除 ${file.name}`);
      await loadFiles();
    } catch (error) {
      showMessage(error.message, true);
      deleteButton.disabled = false;
      deleteButton.textContent = '删除';
    }
  });

  return row;
}

async function loadFiles() {
  refreshButton.disabled = true;
  clearButton.disabled = true;
  refreshButton.textContent = '刷新中';

  try {
    const response = await fetch('/api/files', { cache: 'no-store' });
    if (!response.ok) {
      throw new Error(await readError(response));
    }

    const data = await response.json();
    currentFiles = data.files;
    fileList.replaceChildren(...data.files.map(createFileRow));
    emptyState.hidden = data.files.length > 0;
  } catch (error) {
    showMessage(error.message, true);
  } finally {
    refreshButton.disabled = false;
    clearButton.disabled = currentFiles.length === 0;
    refreshButton.textContent = '刷新';
  }
}

async function clearFiles() {
  if (!currentFiles.length) return;

  const fileCount = currentFiles.length;
  if (!window.confirm(`确定清空服务器中的 ${fileCount} 个文件吗？此操作无法撤销。`)) {
    return;
  }

  clearButton.disabled = true;
  refreshButton.disabled = true;
  clearButton.textContent = '清空中';

  try {
    const response = await fetch('/api/files', { method: 'DELETE' });
    if (!response.ok) {
      throw new Error(await readError(response));
    }

    const data = await response.json();
    closePreview();
    showMessage(data.message || '文件已全部清空');
    await loadFiles();
  } catch (error) {
    showMessage(error.message, true);
  } finally {
    clearButton.textContent = '清空全部';
    clearButton.disabled = currentFiles.length === 0;
    refreshButton.disabled = false;
  }
}

function uploadFiles() {
  if (!selectedFiles.length) return;

  const oversizedFile = selectedFiles.find((file) => file.size > 100 * 1024 * 1024);
  if (oversizedFile) {
    showMessage(`${oversizedFile.name} 超过 100 MB`, true);
    return;
  }

  const formData = new FormData();
  selectedFiles.forEach((file) => formData.append('files', file, file.name));

  uploadButton.disabled = true;
  chooseButton.disabled = true;
  progressPanel.hidden = false;
  progressBar.style.width = '0%';
  progressText.textContent = '0%';

  const request = new XMLHttpRequest();
  request.open('POST', '/api/files');
  request.responseType = 'json';

  request.upload.addEventListener('progress', (event) => {
    if (!event.lengthComputable) return;
    const percent = Math.round((event.loaded / event.total) * 100);
    progressBar.style.width = `${percent}%`;
    progressText.textContent = `${percent}%`;
  });

  request.addEventListener('load', async () => {
    uploadButton.disabled = false;
    chooseButton.disabled = false;

    if (request.status >= 200 && request.status < 300) {
      showMessage(request.response?.message || '上传成功');
      selectedFiles = [];
      fileInput.value = '';
      selectionPanel.hidden = true;
      progressPanel.hidden = true;
      await loadFiles();
      return;
    }

    showMessage(request.response?.message || '上传失败', true);
  });

  request.addEventListener('error', () => {
    uploadButton.disabled = false;
    chooseButton.disabled = false;
    showMessage('网络连接失败，请稍后重试', true);
  });

  request.send(formData);
}

chooseButton.addEventListener('click', (event) => {
  event.stopPropagation();
  fileInput.click();
});

dropZone.addEventListener('click', () => fileInput.click());
dropZone.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    fileInput.click();
  }
});

fileInput.addEventListener('change', () => updateSelection(fileInput.files));
uploadButton.addEventListener('click', uploadFiles);
refreshButton.addEventListener('click', loadFiles);
clearButton.addEventListener('click', clearFiles);
previewClose.addEventListener('click', closePreview);
previewBackdrop.addEventListener('click', closePreview);
textEditorClose.addEventListener('click', () => closeTextEditor());
textEditorCancel.addEventListener('click', () => closeTextEditor());
textEditorBackdrop.addEventListener('click', () => closeTextEditor());
textEditorSave.addEventListener('click', saveTextFile);
textEditorInput.addEventListener('input', updateEditorStatus);
previewImage.addEventListener('error', () => {
  if (!previewModal.hidden) {
    showMessage('图片加载失败，请稍后重试', true);
  }
});
document.addEventListener('keydown', (event) => {
  if (
    !textEditorModal.hidden &&
    event.key.toLowerCase() === 's' &&
    (event.ctrlKey || event.metaKey)
  ) {
    event.preventDefault();
    saveTextFile();
    return;
  }

  if (event.key === 'Escape') {
    if (!textEditorModal.hidden) {
      closeTextEditor();
    } else {
      closePreview();
    }
  }
});

window.addEventListener('beforeunload', (event) => {
  if (!hasUnsavedTextChanges()) return;
  event.preventDefault();
  event.returnValue = '';
});

['dragenter', 'dragover'].forEach((eventName) => {
  dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropZone.classList.add('is-dragging');
  });
});

['dragleave', 'drop'].forEach((eventName) => {
  dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropZone.classList.remove('is-dragging');
  });
});

dropZone.addEventListener('drop', (event) => {
  updateSelection(event.dataTransfer.files);
});

loadFiles();
