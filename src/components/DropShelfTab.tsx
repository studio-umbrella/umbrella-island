import React from 'react';
import { FolderOpen, Trash2, Copy, FileText, UploadCloud, X, Plus, Camera, Sparkles } from 'lucide-react';
import { ShelfFile } from '../types';

interface DropShelfTabProps {
  files: ShelfFile[];
  isDraggingOver: boolean;
  isCapturing?: boolean;
  onAddFilesClick: () => void;
  onCaptureScreenshot: () => void;
  onSendToAi: (file: ShelfFile) => void;
  onRemoveFile: (path: string) => void;
  onClearAll: () => void;
  onStartNativeDrag: (path: string) => void;
  onShowInFolder: (path: string) => void;
  onCopyPath: (path: string) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} ГБ`;
}

function extAccent(ext: string): string {
  const e = ext.toLowerCase();
  if (['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(e)) return '#38bdf8';
  if (['.pdf', '.doc', '.docx', '.txt', '.md'].includes(e)) return '#f59e0b';
  if (['.zip', '.rar', '.7z'].includes(e)) return '#c084fc';
  if (['.mp4', '.mov', '.mkv', '.mp3', '.wav'].includes(e)) return '#ec4899';
  return '#94a3b8';
}

export const DropShelfTab: React.FC<DropShelfTabProps> = ({
  files,
  isDraggingOver,
  isCapturing,
  onAddFilesClick,
  onCaptureScreenshot,
  onSendToAi,
  onRemoveFile,
  onClearAll,
  onStartNativeDrag,
  onShowInFolder,
  onCopyPath,
}) => {
  if (files.length === 0) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 2 }}>
        <div
          className={`shelf-dropzone ${isDraggingOver ? 'dragging-over' : ''}`}
          onClick={onAddFilesClick}
          style={{
            padding: '12px 12px',
            display: 'flex',
            alignItems: 'center',
            gap: 11,
            cursor: 'pointer',
          }}
        >
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: 11,
              background: 'rgba(10, 132, 255, 0.14)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <UploadCloud size={18} color="#38bdf8" />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 12, fontWeight: 650, color: '#fff' }}>
              {isDraggingOver ? 'Отпусти для закрепления!' : 'Полка файлов (Drop Shelf)'}
            </div>
            <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', lineHeight: 1.3 }}>
              Перетащи сюда или нажми, чтобы выбрать файлы
            </div>
          </div>
          <button
            className="glass-btn"
            disabled={isCapturing}
            style={{
              height: 26,
              padding: '0 9px',
              fontSize: 10,
              fontWeight: 600,
              gap: 4,
              opacity: isCapturing ? 0.55 : 1,
            }}
            onClick={(e) => {
              e.stopPropagation();
              onCaptureScreenshot();
            }}
            title="Сделать снимок экрана прямо на полку (Alt+Shift+P)"
          >
            <Camera size={11.5} color="#38bdf8" />
            {isCapturing ? '...' : 'Скрин'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 2 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
        <span style={{ fontSize: 10.5, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
          Файлов: <strong style={{ color: '#fff' }}>{files.length}</strong> · Потяни наружу
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <button
            className="glass-btn"
            disabled={isCapturing}
            style={{ padding: '0 8px', height: 22, fontSize: 10, gap: 3.5, opacity: isCapturing ? 0.55 : 1 }}
            onClick={onCaptureScreenshot}
            title="Снимок экрана (Alt+Shift+P)"
          >
            <Camera size={10.5} color="#38bdf8" />
            {isCapturing ? '...' : 'Скрин'}
          </button>
          <button
            className="glass-btn"
            style={{ padding: '0 8px', height: 22, fontSize: 10, gap: 3 }}
            onClick={onAddFilesClick}
          >
            <Plus size={10.5} />
            Добавить
          </button>
          <button
            className="glass-btn"
            style={{ padding: '0 8px', height: 22, fontSize: 10, gap: 3, color: '#ff6961' }}
            onClick={onClearAll}
          >
            <Trash2 size={10.5} />
            Очистить
          </button>
        </div>
      </div>

      <div
        className={`sleek-scroll ${isDraggingOver ? 'shelf-dropzone dragging-over' : ''}`}
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 5,
          maxHeight: 154,
          paddingRight: 2,
        }}
      >
        {files.map((file) => {
          const cleanExt = (file.ext || '').replace('.', '').toUpperCase();
          return (
            <div
              key={file.path}
              className="shelf-file-card"
              draggable
              onDragStart={(e) => {
                e.preventDefault();
                onStartNativeDrag(file.path);
              }}
            >
              <div
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 8.5,
                  background: 'rgba(255,255,255,0.08)',
                  border: '0.5px solid rgba(255,255,255,0.14)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  overflow: 'hidden',
                  flexShrink: 0,
                }}
              >
                {file.preview ? (
                  <img src={file.preview} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : (
                  <FileText size={14} color={extAccent(file.ext)} />
                )}
              </div>

              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 11.5, fontWeight: 620, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {file.name}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 1 }}>
                  {cleanExt && (
                    <span
                      style={{
                        fontSize: 8.5,
                        fontWeight: 700,
                        color: extAccent(file.ext),
                        background: `${extAccent(file.ext)}1c`,
                        padding: '0.5px 4.5px',
                        borderRadius: 4,
                        letterSpacing: '0.03em',
                      }}
                    >
                      {cleanExt}
                    </span>
                  )}
                  <span style={{ fontSize: 9.5, color: 'var(--text-muted)' }}>
                    {file.isDirectory ? 'Папка' : formatBytes(file.size)}
                  </span>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                <button
                  className="glass-btn"
                  style={{ width: 21, height: 21, background: 'transparent', boxShadow: 'none' }}
                  title="Обсудить файл в AI Чате"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSendToAi(file);
                  }}
                >
                  <Sparkles size={11} color="#c084fc" />
                </button>
                <button
                  className="glass-btn"
                  style={{ width: 21, height: 21, background: 'transparent', boxShadow: 'none' }}
                  title="Скопировать путь"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCopyPath(file.path);
                  }}
                >
                  <Copy size={11} color="rgba(255,255,255,0.65)" />
                </button>
                <button
                  className="glass-btn"
                  style={{ width: 21, height: 21, background: 'transparent', boxShadow: 'none' }}
                  title="Показать в папке"
                  onClick={(e) => {
                    e.stopPropagation();
                    onShowInFolder(file.path);
                  }}
                >
                  <FolderOpen size={11} color="rgba(255,255,255,0.65)" />
                </button>
                <button
                  className="glass-btn"
                  style={{ width: 21, height: 21, background: 'transparent', boxShadow: 'none' }}
                  title="Убрать"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemoveFile(file.path);
                  }}
                >
                  <X size={11.5} color="rgba(255,255,255,0.55)" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
