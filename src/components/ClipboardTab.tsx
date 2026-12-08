import React, { useMemo, useState } from 'react';
import { Clipboard, Check, ExternalLink, Trash2, Code2, Link2, Pin, Sparkles, X } from 'lucide-react';
import { ClipboardItem } from '../types';

interface ClipboardTabProps {
  items: ClipboardItem[];
  onCopyItem: (text: string) => void;
  onOpenUrl: (url: string) => void;
  onTogglePin: (id: string) => void;
  onRemoveItem: (id: string) => void;
  onAskAi: (text: string) => void;
  onClear: () => void;
}

type ClipFilter = 'all' | 'url' | 'code' | 'color';

export const ClipboardTab: React.FC<ClipboardTabProps> = ({
  items,
  onCopyItem,
  onOpenUrl,
  onTogglePin,
  onRemoveItem,
  onAskAi,
  onClear,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<ClipFilter>('all');

  const sortedItems = useMemo(() => {
    const filtered = filter === 'all' ? items : items.filter((i) => i.kind === filter);
    return [...filtered].sort((a, b) => {
      if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
      return b.timestamp - a.timestamp;
    });
  }, [items, filter]);

  if (items.length === 0) {
    return (
      <div
        className="apple-card"
        style={{
          padding: '10px 11px',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          marginTop: 2,
        }}
      >
        <div
          style={{
            width: 34,
            height: 34,
            borderRadius: 10,
            background: 'rgba(168, 85, 247, 0.16)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <Clipboard size={16} color="#c084fc" />
        </div>
        <div>
          <div style={{ fontSize: 12, fontWeight: 650 }}>Буфер обмена чист</div>
          <div style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
            Скопируй текст, ссылку, код или #HEX — всё появится здесь
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 5.5, paddingTop: 2 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
          {(['all', 'url', 'code', 'color'] as const).map((f) => {
            const labels: Record<ClipFilter, string> = {
              all: `Все (${items.length})`,
              url: 'Ссылки',
              code: 'Код',
              color: 'Цвета',
            };
            const active = filter === f;
            return (
              <button
                key={f}
                className={`glass-btn ${active ? 'active' : ''}`}
                style={{
                  height: 21,
                  padding: '0 7.5px',
                  fontSize: 9.8,
                  fontWeight: active ? 620 : 520,
                  background: active ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.045)',
                  boxShadow: 'none',
                }}
                onClick={() => setFilter(f)}
              >
                {labels[f]}
              </button>
            );
          })}
        </div>

        <button
          className="glass-btn"
          style={{ padding: '0 8px', height: 21, fontSize: 10, gap: 3, color: '#ff6961' }}
          onClick={onClear}
          title="Очистить незакреплённые записи"
        >
          <Trash2 size={10.5} />
          Очистить
        </button>
      </div>

      <div className="sleek-scroll" style={{ display: 'flex', flexDirection: 'column', gap: 4.5, maxHeight: 154 }}>
        {sortedItems.length === 0 ? (
          <div style={{ fontSize: 11, color: 'var(--text-muted)', textAlign: 'center', padding: '12px 0' }}>
            Нет записей в этой категории
          </div>
        ) : (
          sortedItems.map((item) => {
            const isCopied = copiedId === item.id;
            return (
              <div
                key={item.id}
                onClick={() => {
                  onCopyItem(item.text);
                  setCopiedId(item.id);
                  setTimeout(() => setCopiedId((prev) => (prev === item.id ? null : prev)), 1200);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '6px 8.5px',
                  borderRadius: 12,
                  background: isCopied
                    ? 'rgba(48, 209, 88, 0.16)'
                    : item.pinned
                      ? 'linear-gradient(180deg, rgba(255, 159, 10, 0.11), rgba(255, 255, 255, 0.045))'
                      : 'linear-gradient(180deg, rgba(255,255,255,0.068), rgba(255,255,255,0.04))',
                  border: `0.5px solid ${item.pinned ? 'rgba(255, 159, 10, 0.28)' : 'rgba(255,255,255,0.095)'}`,
                  boxShadow: 'inset 0 0.5px 0 rgba(255,255,255,0.1)',
                  cursor: 'pointer',
                  transition: 'background 0.15s ease',
                }}
              >
                {item.kind === 'color' && item.colorHex ? (
                  <span
                    style={{
                      width: 15,
                      height: 15,
                      borderRadius: 5,
                      background: item.colorHex,
                      border: '1px solid rgba(255,255,255,0.4)',
                      boxShadow: `0 0 8px ${item.colorHex}55`,
                      flexShrink: 0,
                    }}
                  />
                ) : item.kind === 'url' ? (
                  <Link2 size={13.5} color="#38bdf8" style={{ flexShrink: 0 }} />
                ) : item.kind === 'code' ? (
                  <Code2 size={13.5} color="#c084fc" style={{ flexShrink: 0 }} />
                ) : (
                  <Clipboard size={13} color="rgba(255,255,255,0.55)" style={{ flexShrink: 0 }} />
                )}

                <div
                  style={{
                    flex: 1,
                    minWidth: 0,
                    fontSize: 11,
                    color: '#fff',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    fontFamily: item.kind === 'code' ? 'Consolas, monospace' : undefined,
                  }}
                >
                  {item.text}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
                  <button
                    className="glass-btn"
                    style={{
                      width: 21,
                      height: 21,
                      background: item.pinned ? 'rgba(255, 159, 10, 0.2)' : 'transparent',
                      boxShadow: 'none',
                    }}
                    title={item.pinned ? 'Открепить' : 'Закрепить вверху'}
                    onClick={(e) => {
                      e.stopPropagation();
                      onTogglePin(item.id);
                    }}
                  >
                    <Pin size={10.5} color={item.pinned ? 'var(--ios-orange)' : 'rgba(255,255,255,0.45)'} />
                  </button>

                  <button
                    className="glass-btn"
                    style={{ width: 21, height: 21, background: 'transparent', boxShadow: 'none' }}
                    title="Отправить в AI Чат"
                    onClick={(e) => {
                      e.stopPropagation();
                      onAskAi(item.text);
                    }}
                  >
                    <Sparkles size={10.5} color="#c084fc" />
                  </button>

                  {item.kind === 'url' && (
                    <button
                      className="glass-btn"
                      style={{ width: 21, height: 21, background: 'transparent', boxShadow: 'none' }}
                      title="Открыть ссылку"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenUrl(item.text);
                      }}
                    >
                      <ExternalLink size={10.5} />
                    </button>
                  )}

                  <button
                    className="glass-btn"
                    style={{
                      width: 21,
                      height: 21,
                      background: 'transparent',
                      boxShadow: 'none',
                      color: 'rgba(255, 105, 97, 0.78)',
                    }}
                    title="Удалить эту запись"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveItem(item.id);
                    }}
                  >
                    <X size={11} />
                  </button>

                  {isCopied && <Check size={12.5} color="var(--ios-green)" style={{ marginLeft: 2 }} />}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
